# 校园社团智能推荐 Web 后端 (`campus_club_backend`)

基于 **FastAPI + SQLAlchemy 2.0 + HTTPX Async SSE** 构建的双端联动后端，与工作区中的 Dify 自定义插件 `../campus_club_plugin` 字段 100% 对齐。

## 快速启动

```bash
cp .env.example .env
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

启动后浏览器访问 `http://127.0.0.1:8000/docs` 即可打开交互式 Swagger 接口文档。

## 核心接口分组

1. **供 Dify 插件 (`campus_club_plugin`) 回调接口**（支持 `DIFY_PLUGIN_SECRET` Bearer 鉴权）：
   - `GET /api/health`：插件保存配置时的连通性校验
   - `GET /api/dify-tools/clubs`：拉取全量社团活动时段、标签、校区与实时剩余名额
   - `GET /api/dify-tools/clubs/quota?club_id=...`：查询单社团剩余名额
   - `POST /api/dify-tools/clubs/apply`：原子扣减名额、防重复投递并生成预报名单号
2. **供 Web 前端门户调用的业务接口**：
   - `GET /api/clubs` & `GET /api/clubs/{club_id}`：社团广场与详情页
   - `POST /api/clubs/apply`：网页端点击推荐卡片「一键报名」
   - `GET /api/students/{student_id}/applications`：个人中心查看所有报名记录（含 AI 对话投递）
   - `POST /api/admin/clubs`：后台新增/修改社团，并异步自动同步至 Dify 向量知识库
3. **供 Web 前端聊天组件调用的 Dify BFF 流式接口**：
   - `POST /api/ai/club-chat`：服务端隐藏 `DIFY_APP_API_KEY`，异步透传 Dify SSE 流（未填 Key 时支持本地 Mock 流式返回）
   - `POST /api/ai/chat-stop/{task_id}`：中断当前推理
   - `POST /api/ai/feedback`：点赞/点踩回传 Dify 标注后台
   - `GET /api/ai/sessions/{student_id}`：查询学生的历史推荐会话列表
