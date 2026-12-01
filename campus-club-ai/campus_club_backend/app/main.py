from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.config import settings
from app.database import init_db_and_seed
from app.routers import ai_bff, dify_tools, web_clubs


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db_and_seed()
    yield


app = FastAPI(
    title="校园社团智能推荐 Web 后端 (FastAPI + Dify BFF)",
    description="同时提供：① 供 Dify 自定义插件回调的实时社团与报名接口；② 供 Web 前端调用的社团门户与 Dify SSE 流式对话代理接口。",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(dify_tools.router, tags=["1. Dify 插件与工具回调接口"])
app.include_router(web_clubs.router, tags=["2. Web 网站社团门户接口"])
app.include_router(ai_bff.router, tags=["3. Web 网站 AI 推荐流式 BFF 接口"])

FRONTEND_DIR = Path(__file__).resolve().parents[2] / "campus_club_frontend"
if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
