from collections.abc import Generator
import json
from pathlib import Path
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy import create_engine
from app.config import settings
from app.models import Base, Club, ClubApplication

connect_args = {"check_same_thread": False} if settings.database_url.startswith("sqlite") else {}
engine = create_engine(settings.database_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

SEED_JSON_PATH = Path(__file__).resolve().with_name("bupt_clubs_seed.json")
LEGACY_DEMO_CLUB_IDS = {
    "club_robo_001",
    "club_acm_002",
    "club_boardgame_003",
    "club_band_004",
    "club_volunteer_005",
}


def load_seed_clubs() -> list[dict]:
    with SEED_JSON_PATH.open("r", encoding="utf-8") as f:
        return json.load(f)


SEED_CLUBS: list[dict] = load_seed_clubs()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db_and_seed() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        existing_ids = set(db.scalars(select(Club.club_id)).all())

        # 若数据库中只有早期 5 条演示社团且尚无真实报名关联，自动替换为 127 个北邮真实社团
        if existing_ids and existing_ids.issubset(LEGACY_DEMO_CLUB_IDS):
            applied_legacy = db.scalar(
                select(ClubApplication.id).where(ClubApplication.club_id.in_(LEGACY_DEMO_CLUB_IDS)).limit(1)
            )
            if not applied_legacy:
                db.execute(delete(Club).where(Club.club_id.in_(LEGACY_DEMO_CLUB_IDS)))
                existing_ids.clear()

        added = False
        for item in SEED_CLUBS:
            if item["club_id"] not in existing_ids:
                db.add(Club(**item))
                added = True

        if added:
            db.commit()
