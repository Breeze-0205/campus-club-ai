from collections.abc import Generator
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from app.config import settings
from app.models import Base, Club

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

SEED_CLUBS: list[dict] = [
    {
        "club_id": "club_robo_001",
        "name": "机器人科技创新战队",
        "category": "科技学术",
        "campus": ["主校区"],
        "slots": ["周三下午", "周六上午", "周六下午"],
        "tags": ["机器人", "编程", "算法", "嵌入式", "机械", "竞赛", "保研", "动手", "科技"],
        "beginner_friendly": True,
        "remaining_quota": 12,
        "fee": 0,
        "summary": "备战全国大学生机器人大赛 RoboMaster，下设电控、视觉算法、机械与新媒体运营四大组。",
        "achievements": "2025-2026 赛季全国一等奖",
    },
    {
        "club_id": "club_acm_002",
        "name": "ACM 算法与程序设计协会",
        "category": "科技学术",
        "campus": ["主校区", "东校区"],
        "slots": ["周日晚"],
        "tags": ["编程", "算法", "计算机", "竞赛", "刷题", "大厂", "蓝桥杯"],
        "beginner_friendly": True,
        "remaining_quota": 25,
        "fee": 0,
        "summary": "每周日开展新生算法讲堂与校内天梯训练赛，组队征战 ICPC / CCPC 与蓝桥杯。",
        "achievements": "近两年斩获 ICPC 区域赛金奖 3 项",
    },
    {
        "club_id": "club_boardgame_003",
        "name": "迷雾推理桌游社",
        "category": "兴趣社交",
        "campus": ["主校区", "东校区"],
        "slots": ["周五晚"],
        "tags": ["桌游", "推理", "社交", "交友", "轻松", "破冰", "社恐友好", "解压"],
        "beginner_friendly": True,
        "remaining_quota": 30,
        "fee": 30,
        "summary": "涵盖阿瓦隆、血染钟楼、德式策略与跑团，无出勤打卡压力，每桌配学长学姐带玩。",
        "achievements": "校十佳人气兴趣社团",
    },
    {
        "club_id": "club_band_004",
        "name": "回声现代乐队社",
        "category": "文艺展演",
        "campus": ["主校区"],
        "slots": ["周四晚"],
        "tags": ["音乐", "吉他", "架子鼓", "乐队", "唱歌", "演出", "文艺"],
        "beginner_friendly": False,
        "remaining_quota": 6,
        "fee": 50,
        "summary": "拥有独立隔音排练房，承接草坪音乐节与迎新晚会压轴演出，需具备基础乐器或声乐能力。",
        "achievements": "校园十佳歌手合作乐队",
    },
    {
        "club_id": "club_volunteer_005",
        "name": "星火青年公益支教团",
        "category": "公益志愿",
        "campus": ["主校区", "东校区"],
        "slots": ["周日上午"],
        "tags": ["公益", "志愿", "支教", "志愿时长", "爱心", "沟通", "交友"],
        "beginner_friendly": True,
        "remaining_quota": 40,
        "fee": 0,
        "summary": "周末开展周边社区科普课堂与寒暑假乡村支教，全程认证官方志愿服务时长。",
        "achievements": "省级优秀大学生志愿服务队",
    },
]


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db_and_seed() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        has_any = db.scalar(select(Club.club_id).limit(1))
        if not has_any:
            for item in SEED_CLUBS:
                db.add(Club(**item))
            db.commit()
