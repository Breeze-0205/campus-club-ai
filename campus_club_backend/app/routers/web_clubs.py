import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import SessionLocal, get_db
from app.models import Club, ClubApplication
from app.routers.dify_tools import cancel_application_core, submit_application_core
from app.schemas import (
    ApplicationRecordOut,
    ClubApplyIn,
    ClubApplyOut,
    ClubCancelIn,
    ClubCancelOut,
    ClubCreateOrUpdateIn,
    ClubDetailOut,
)

router = APIRouter(prefix="/api")


def _build_club_markdown_chunk(club: Club) -> str:
    """将数据库中的社团记录渲染为标准的 Dify RAG 知识库 Markdown 档案片段。"""
    beginner_str = "友好" if club.beginner_friendly else "需一定基础"
    fee_str = "免会费" if club.fee == 0 else f"{club.fee} 元/学期"
    return (
        f"### [{club.club_id}] {club.name}\n"
        f"- **社团ID**: {club.club_id}\n"
        f"- **所属类别**: {club.category}\n"
        f"- **所在校区**: {' / '.join(club.campus)}\n"
        f"- **固定活动时间**: {'、'.join(club.slots)}\n"
        f"- **兴趣标签**: {'、'.join(club.tags)}\n"
        f"- **零基础友好度**: {beginner_str}\n"
        f"- **社团会费**: {fee_str}\n"
        f"- **核心亮点**: {club.summary}\n"
        f"- **往期成果**: {club.achievements}\n"
    )


async def sync_club_to_dify_knowledge_base(club_id: str) -> None:
    """后台异步任务：当网站管理员新增或修改社团信息时，自动同步到 Dify 知识库。"""
    if not (settings.dify_dataset_id and settings.dify_dataset_api_key):
        return

    with SessionLocal() as db:
        club = db.get(Club, club_id)
        if not club:
            return
        text_chunk = _build_club_markdown_chunk(club)
        existing_doc_id = club.dify_document_id
        doc_name = f"{club.club_id}_{club.name}.md"

    headers = {
        "Authorization": f"Bearer {settings.dify_dataset_api_key}",
        "Content-Type": "application/json",
    }
    base = settings.dify_base_url.rstrip("/")

    async with httpx.AsyncClient(timeout=15.0) as client:
        if existing_doc_id:
            url = f"{base}/datasets/{settings.dify_dataset_id}/documents/{existing_doc_id}/update_by_text"
            resp = await client.post(url, headers=headers, json={"name": doc_name, "text": text_chunk})
            if resp.is_success:
                return

        create_url = f"{base}/datasets/{settings.dify_dataset_id}/document/create_by_text"
        payload = {
            "name": doc_name,
            "text": text_chunk,
            "indexing_technique": "high_quality",
            "process_rule": {"mode": "automatic"},
        }
        resp = await client.post(create_url, headers=headers, json=payload)
        if resp.is_success:
            doc_id = resp.json().get("document", {}).get("id")
            if doc_id:
                with SessionLocal() as db:
                    c = db.get(Club, club_id)
                    if c:
                        c.dify_document_id = doc_id
                        db.commit()


@router.get("/clubs", response_model=list[ClubDetailOut], summary="Web 前端获取社团列表（支持按类别与校区筛选）")
def list_web_clubs(
    category: str | None = Query(default=None),
    campus: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[ClubDetailOut]:
    stmt = select(Club).order_by(Club.club_id)
    if category:
        stmt = stmt.where(Club.category == category)
    clubs = db.scalars(stmt).all()
    if campus:
        clubs = [c for c in clubs if campus in (c.campus or [])]
    return [ClubDetailOut.model_validate(c) for c in clubs]


@router.get("/clubs/{club_id}", response_model=ClubDetailOut, summary="Web 前端获取单个社团详情页信息")
def get_web_club_detail(club_id: str, db: Session = Depends(get_db)) -> ClubDetailOut:
    club = db.get(Club, club_id)
    if not club:
        raise HTTPException(status_code=404, detail="社团不存在")
    return ClubDetailOut.model_validate(club)


@router.post("/clubs/apply", response_model=ClubApplyOut, summary="Web 前端点击推荐卡片上的「一键报名」按钮")
def apply_club_from_web(payload: ClubApplyIn, db: Session = Depends(get_db)) -> ClubApplyOut:
    return submit_application_core(db=db, payload=payload, source="web_portal")


@router.post("/clubs/cancel", response_model=ClubCancelOut, summary="Web 前端取消社团预报名并自动回补名额")
def cancel_club_from_web(payload: ClubCancelIn, db: Session = Depends(get_db)) -> ClubCancelOut:
    return cancel_application_core(db=db, club_id=payload.club_id, student_id=payload.student_id)


@router.delete(
    "/students/{student_id}/applications/{club_id}",
    response_model=ClubCancelOut,
    summary="个人中心按学生学号与社团 ID 撤回预报名记录",
)
def delete_student_application(student_id: str, club_id: str, db: Session = Depends(get_db)) -> ClubCancelOut:
    return cancel_application_core(db=db, club_id=club_id, student_id=student_id)


@router.get(
    "/students/{student_id}/applications",
    response_model=list[ApplicationRecordOut],
    summary="个人中心查询学生的全部社团报名记录（含 AI 对话投递与网页投递）",
)
def list_student_applications(student_id: str, db: Session = Depends(get_db)) -> list[ApplicationRecordOut]:
    rows = db.scalars(
        select(ClubApplication)
        .where(ClubApplication.student_id == student_id)
        .order_by(ClubApplication.created_at.desc())
    ).all()
    return [ApplicationRecordOut.model_validate(r) for r in rows]


@router.post("/admin/clubs", response_model=ClubDetailOut, summary="网站后台新增/更新社团并自动同步至 Dify 知识库")
def upsert_club_and_sync_kb(
    payload: ClubCreateOrUpdateIn,
    bg_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
) -> ClubDetailOut:
    club = db.get(Club, payload.club_id)
    data = payload.model_dump()
    if club:
        for k, v in data.items():
            setattr(club, k, v)
    else:
        club = Club(**data)
        db.add(club)

    db.commit()
    db.refresh(club)
    bg_tasks.add_task(sync_club_to_dify_knowledge_base, club.club_id)
    return ClubDetailOut.model_validate(club)
