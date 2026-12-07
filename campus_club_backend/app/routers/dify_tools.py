from datetime import datetime, timezone
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import get_db
from app.deps import verify_dify_plugin_secret
from app.models import Club, ClubApplication
from app.schemas import ClubApplyIn, ClubApplyOut, ClubCancelIn, ClubCancelOut, ClubPluginItem

router = APIRouter(dependencies=[Depends(verify_dify_plugin_secret)])


def submit_application_core(db: Session, payload: ClubApplyIn, source: str) -> ClubApplyOut:
    """统一的原子报名处理逻辑（供 Dify 插件与 Web 网页按钮共同复用，防超卖、防重复投递）。"""
    club = db.get(Club, payload.club_id)
    if not club:
        raise HTTPException(status_code=404, detail=f"未找到社团 {payload.club_id}")

    existing = db.scalar(
        select(ClubApplication).where(
            ClubApplication.club_id == payload.club_id,
            ClubApplication.student_id == payload.student_id,
        )
    )
    if existing:
        return ClubApplyOut(
            status="already_applied",
            application_no=existing.application_no,
            club_id=club.club_id,
            club_name=club.name,
            student_id=payload.student_id,
            remaining_quota=club.remaining_quota,
            next_step=f"你已投递过【{club.name}】（单号：{existing.application_no}），无需重复报名，请留意面试通知。",
        )

    if club.remaining_quota <= 0:
        raise HTTPException(status_code=409, detail=f"【{club.name}】本轮招新名额已满")

    ticket_no = f"APP-{datetime.now(timezone.utc).strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    app_record = ClubApplication(
        application_no=ticket_no,
        club_id=club.club_id,
        student_id=payload.student_id,
        reason=payload.reason,
        source=source,
        status="pending_interview",
    )
    club.remaining_quota -= 1
    db.add(app_record)
    db.commit()
    db.refresh(club)

    return ClubApplyOut(
        status="submitted",
        application_no=ticket_no,
        club_id=club.club_id,
        club_name=club.name,
        student_id=payload.student_id,
        remaining_quota=club.remaining_quota,
        next_step=f"已成功向【{club.name}】提交预报名（单号：{ticket_no}），可在网站「个人中心 -> 我的招新投递」查看进度。",
    )


def cancel_application_core(db: Session, club_id: str, student_id: str) -> ClubCancelOut:
    """统一的原子取消报名逻辑（删除预报名记录并自动回补社团剩余名额）。"""
    existing = db.scalar(
        select(ClubApplication).where(
            ClubApplication.club_id == club_id,
            ClubApplication.student_id == student_id,
        )
    )
    if not existing:
        raise HTTPException(status_code=404, detail="未找到该社团的预报名记录，可能已取消")

    old_ticket_no = existing.application_no
    club = db.get(Club, club_id)
    if club:
        club.remaining_quota += 1

    db.delete(existing)
    db.commit()
    if club:
        db.refresh(club)

    club_name = club.name if club else club_id
    remaining_quota = club.remaining_quota if club else 0
    return ClubCancelOut(
        status="cancelled",
        application_no=old_ticket_no,
        club_id=club_id,
        club_name=club_name,
        student_id=student_id,
        remaining_quota=remaining_quota,
        message=f"已取消【{club_name}】的预报名（原单号：{old_ticket_no}），名额已释放。",
    )


@router.get("/api/health", summary="Dify 插件凭据连通性健康检查")
def plugin_health_check() -> dict[str, str]:
    """对应 campus_club_plugin/provider/campus_club.py 中的 _validate_credentials 校验接口。"""
    return {"status": "ok", "service": "campus-club-fastapi"}


@router.get("/api/dify-tools/clubs", summary="供 Dify 排课打分插件拉取全量在招社团实时数据")
def list_clubs_for_plugin(db: Session = Depends(get_db)) -> dict[str, list[ClubPluginItem]]:
    """对应 ClubSmartScorerTool._fetch_clubs() 的返回结构。"""
    clubs = db.scalars(select(Club).order_by(Club.club_id)).all()
    return {"clubs": [ClubPluginItem.model_validate(c) for c in clubs]}


@router.get("/api/dify-tools/clubs/quota", summary="查询单个社团实时剩余名额（兼容 OpenAPI 自定义工具）")
def get_single_club_quota(
    club_id: str = Query(..., description="社团唯一 ID，如 club_robo_001"),
    db: Session = Depends(get_db),
) -> dict:
    club = db.get(Club, club_id)
    if not club:
        raise HTTPException(status_code=404, detail=f"未找到社团 {club_id}")
    return {
        "club_id": club.club_id,
        "name": club.name,
        "open_for_registration": club.remaining_quota > 0,
        "remaining_quota": club.remaining_quota,
        "activity_slots": club.slots,
    }


@router.post("/api/dify-tools/clubs/apply", response_model=ClubApplyOut, summary="供 Dify 插件提交预报名意向单")
def apply_club_from_dify(payload: ClubApplyIn, db: Session = Depends(get_db)) -> ClubApplyOut:
    """对应 ClubQuickApplyTool._invoke() 调用的报名写入接口。"""
    return submit_application_core(db=db, payload=payload, source="dify_agent")


@router.post("/api/dify-tools/clubs/cancel", response_model=ClubCancelOut, summary="供 Dify 插件取消预报名意向单")
def cancel_club_from_dify(payload: ClubCancelIn, db: Session = Depends(get_db)) -> ClubCancelOut:
    return cancel_application_core(db=db, club_id=payload.club_id, student_id=payload.student_id)
