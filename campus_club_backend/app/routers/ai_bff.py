import asyncio
from collections.abc import AsyncGenerator
import json
import uuid
import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import SessionLocal, get_db
from app.models import ChatMessageLog, ChatSession
from app.schemas import ChatStreamRequest, MessageFeedbackIn

router = APIRouter(prefix="/api/ai")

SSE_HEADERS = {
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no",  # 关键：关闭 Nginx 反向代理缓冲，确保逐字流式推送
}


def _save_chat_session_if_needed(student_id: str, conversation_id: str, first_query: str) -> None:
    if not conversation_id:
        return
    with SessionLocal() as db:
        exists = db.scalar(
            select(ChatSession).where(ChatSession.dify_conversation_id == conversation_id)
        )
        if not exists:
            db.add(
                ChatSession(
                    student_id=student_id,
                    dify_conversation_id=conversation_id,
                    title=first_query[:40],
                )
            )
            db.commit()


def _load_workflow_history_text(conversation_id: str, max_turns: int = 6) -> str:
    """读取当前会话最近 N 轮历史问答，供 Dify Workflow 节点的 `用户输入.history` 实现多轮对话。"""
    if not conversation_id:
        return ""
    with SessionLocal() as db:
        rows = db.scalars(
            select(ChatMessageLog)
            .where(ChatMessageLog.conversation_id == conversation_id)
            .order_by(ChatMessageLog.id.desc())
            .limit(max_turns)
        ).all()
    if not rows:
        return ""
    lines: list[str] = []
    for item in reversed(rows):
        # 去除上一轮末尾供前端渲染卡片的 ```club-cards 块，保持传给 LLM 的上下文干净紧凑
        clean_ans = item.assistant_answer.split("```club-cards", 1)[0].strip()
        lines.append(f"用户：{item.user_query}\n助手：{clean_ans}")
    return "\n\n".join(lines)


def _append_workflow_turn(conversation_id: str, student_id: str, user_query: str, assistant_answer: str) -> None:
    if not conversation_id or not assistant_answer.strip():
        return
    with SessionLocal() as db:
        db.add(
            ChatMessageLog(
                conversation_id=conversation_id,
                student_id=student_id,
                user_query=user_query,
                assistant_answer=assistant_answer.strip(),
            )
        )
        db.commit()


def _extract_workflow_outputs_text(outputs: object) -> str:
    """从 Dify Workflow 结束节点的 outputs 字典中智能提取最终回复文本（兼容任意输出变量名）。"""
    if not isinstance(outputs, dict):
        return ""
    preferred_keys = ("reply", "text", "answer", "output", "result", "rag", "context")
    for key in preferred_keys:
        val = outputs.get(key)
        if isinstance(val, str) and val.strip():
            return val
    str_parts = [v.strip() for v in outputs.values() if isinstance(v, str) and v.strip()]
    return "\n\n".join(str_parts)


async def _mock_dify_sse_stream(req: ChatStreamRequest) -> AsyncGenerator[str, None]:
    """当尚未配置真实 DIFY_APP_API_KEY 时的本地开发模拟 SSE 事件流（严格对齐 Dify Agent 协议）。"""
    conv_id = req.conversation_id or f"mock-conv-{uuid.uuid4().hex[:8]}"
    msg_id = f"mock-msg-{uuid.uuid4().hex[:8]}"
    task_id = f"mock-task-{uuid.uuid4().hex[:8]}"
    _save_chat_session_if_needed(req.student.student_id, conv_id, req.query)

    thought_evt = {
        "event": "agent_thought",
        "task_id": task_id,
        "message_id": msg_id,
        "conversation_id": conv_id,
        "tool": "club_smart_scorer",
        "thought": "正在结合你的专业与空闲时段检索社团并排除课表冲突…",
    }
    yield f"data: {json.dumps(thought_evt, ensure_ascii=False)}\n\n"
    await asyncio.sleep(0.08)

    chunks = [
        f"同学你好！结合你 **{req.student.major}**（{req.student.campus}）的背景，我为你从北邮 127 个注册社团中筛选了 Top 2 核心匹配 + 1 个跨界破冰社团：\n\n",
        "1. **IR机器人社团（匹配度 96%）**：西土城路与沙河双校区覆盖，聚焦机器人技术研讨、制作培训与科创竞赛备赛。\n",
        "2. **周行算法爱好者协会（匹配度 92%）**：专注算法研究与竞赛实践，适合计算机及理工科同学组队打比赛。\n",
        "3. **德馨桌游社（匹配度 86% · 跨界破冰）**：轻松社交、同好聚会，适合课余解压结交新朋友。\n\n",
        "```club-cards\n"
        '[{"club_id":"bupt_club_010","name":"IR机器人社团","match":96,"category":"科技学术","quota_status":"招新中"},'
        '{"club_id":"bupt_club_123","name":"周行算法爱好者协会","match":92,"category":"科技学术","quota_status":"招新中"},'
        '{"club_id":"bupt_club_028","name":"德馨桌游社","match":86,"category":"兴趣社交","quota_status":"招新中"}]\n'
        "```",
    ]
    for piece in chunks:
        evt = {
            "event": "agent_message",
            "task_id": task_id,
            "message_id": msg_id,
            "conversation_id": conv_id,
            "answer": piece,
        }
        yield f"data: {json.dumps(evt, ensure_ascii=False)}\n\n"
        await asyncio.sleep(0.05)

    end_evt = {
        "event": "message_end",
        "task_id": task_id,
        "message_id": msg_id,
        "conversation_id": conv_id,
    }
    yield f"data: {json.dumps(end_evt, ensure_ascii=False)}\n\n"


async def _proxy_dify_workflow_stream(
    client: httpx.AsyncClient,
    req: ChatStreamRequest,
    headers: dict[str, str],
) -> AsyncGenerator[str, None]:
    """
    连接 Dify Workflow 应用 (`POST /v1/workflows/run`)：
    - 自动向 `用户输入` 节点注入 `query`（以及多轮 `history` 与学生画像上下文）
    - 将 Workflow 的 `node_started` / `text_chunk` / `workflow_finished` 事件无缝转换为前端标准 SSE 协议
    - 持久化每一轮问答，让单轮 Workflow 原生具备多轮追问记忆！
    """
    wf_url = f"{settings.dify_base_url.rstrip('/')}/workflows/run"
    conv_id = req.conversation_id if req.conversation_id.startswith("wf-conv-") else f"wf-conv-{uuid.uuid4().hex[:10]}"
    _save_chat_session_if_needed(req.student.student_id, conv_id, req.query)

    history_text = _load_workflow_history_text(conv_id) if settings.dify_workflow_pass_history else ""
    wf_inputs: dict[str, str] = {
        "query": req.query,
        "grade": req.student.grade,
        "major": req.student.major,
        "campus": req.student.campus,
        "free_time": req.student.free_time,
    }
    if settings.dify_workflow_pass_history:
        wf_inputs["history"] = history_text

    wf_payload = {
        "inputs": wf_inputs,
        "response_mode": "streaming",
        "user": f"student_{req.student.student_id}",
    }

    accumulated_chunks: list[str] = []
    final_msg_id = f"wf-msg-{uuid.uuid4().hex[:10]}"
    final_task_id = ""

    async with client.stream("POST", wf_url, headers=headers, json=wf_payload) as resp:
        if resp.status_code != 200:
            err_body = (await resp.aread()).decode("utf-8", errors="replace")
            err_evt = {"event": "error", "status": resp.status_code, "message": err_body}
            yield f"data: {json.dumps(err_evt, ensure_ascii=False)}\n\n"
            return

        async for raw_line in resp.aiter_lines():
            line = raw_line.strip()
            if not line or not line.startswith("data:"):
                continue

            try:
                evt = json.loads(line.removeprefix("data:").strip())
            except json.JSONDecodeError:
                continue

            raw_task_id = evt.get("task_id") or ""
            if raw_task_id:
                final_task_id = f"wf-task-{raw_task_id}"
            if evt.get("workflow_run_id"):
                final_msg_id = f"wf-msg-{evt['workflow_run_id']}"

            event_type = evt.get("event")
            data_obj = evt.get("data") if isinstance(evt.get("data"), dict) else {}

            if event_type == "node_started":
                node_title = data_obj.get("title") or data_obj.get("node_type") or ""
                if node_title and data_obj.get("node_type") not in ("start", "end"):
                    thought_evt = {
                        "event": "agent_thought",
                        "task_id": final_task_id,
                        "message_id": final_msg_id,
                        "conversation_id": conv_id,
                        "thought": f"正在执行工作流节点：{node_title}…",
                    }
                    yield f"data: {json.dumps(thought_evt, ensure_ascii=False)}\n\n"

            elif event_type == "text_chunk":
                chunk_text = data_obj.get("text") or ""
                if chunk_text:
                    accumulated_chunks.append(chunk_text)
                    msg_evt = {
                        "event": "message",
                        "task_id": final_task_id,
                        "message_id": final_msg_id,
                        "conversation_id": conv_id,
                        "answer": chunk_text,
                    }
                    yield f"data: {json.dumps(msg_evt, ensure_ascii=False)}\n\n"

            elif event_type == "workflow_finished":
                status = data_obj.get("status")
                if status in ("failed", "stopped"):
                    err_evt = {
                        "event": "error",
                        "task_id": final_task_id,
                        "message_id": final_msg_id,
                        "conversation_id": conv_id,
                        "message": data_obj.get("error") or f"工作流执行结束状态: {status}",
                    }
                    yield f"data: {json.dumps(err_evt, ensure_ascii=False)}\n\n"
                else:
                    outputs_text = _extract_workflow_outputs_text(data_obj.get("outputs"))
                    # 若工作流未下发流式 text_chunk（如命中意图识别 fixed 固定回复分支），从 outputs 一次性补发
                    if not accumulated_chunks and outputs_text:
                        accumulated_chunks.append(outputs_text)
                        msg_evt = {
                            "event": "message",
                            "task_id": final_task_id,
                            "message_id": final_msg_id,
                            "conversation_id": conv_id,
                            "answer": outputs_text,
                        }
                        yield f"data: {json.dumps(msg_evt, ensure_ascii=False)}\n\n"

            elif event_type == "error":
                err_evt = {
                    "event": "error",
                    "task_id": final_task_id,
                    "message_id": final_msg_id,
                    "conversation_id": conv_id,
                    "message": evt.get("message") or "Dify 工作流调用异常",
                }
                yield f"data: {json.dumps(err_evt, ensure_ascii=False)}\n\n"

    full_answer = "".join(accumulated_chunks)
    _append_workflow_turn(conv_id, req.student.student_id, req.query, full_answer)

    end_evt = {
        "event": "message_end",
        "task_id": final_task_id,
        "message_id": final_msg_id,
        "conversation_id": conv_id,
    }
    yield f"data: {json.dumps(end_evt, ensure_ascii=False)}\n\n"


async def _proxy_dify_sse_stream(req: ChatStreamRequest) -> AsyncGenerator[str, None]:
    """
    智能代理 Dify 流式对话：
    - `DIFY_APP_MODE=workflow`（或当前 `conversation_id` 为 `wf-conv-*`）：直接调用 `/v1/workflows/run`（支持 `用户输入.query` + 多轮 `history`）
    - `DIFY_APP_MODE=chat`：直接调用 `/v1/chat-messages`（Chatflow / Agent）
    - `DIFY_APP_MODE=auto`（默认）：优先尝试 `/v1/chat-messages`，若识别到 API Key 属于 Workflow 应用（`not_chat_app`），自动零配置无缝切换至 `/v1/workflows/run`！
    """
    headers = {
        "Authorization": f"Bearer {settings.dify_app_api_key}",
        "Content-Type": "application/json",
    }
    mode = (settings.dify_app_mode or "auto").strip().lower()
    # 读取超时设为 180 秒（明显大于 Dify 10 秒一次的 ping 间隔，防止深度工具推理时断流）
    timeout = httpx.Timeout(connect=10.0, read=180.0, write=15.0, pool=10.0)

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            if mode == "workflow" or req.conversation_id.startswith("wf-conv-"):
                async for chunk in _proxy_dify_workflow_stream(client, req, headers):
                    yield chunk
                return

            chat_url = f"{settings.dify_base_url.rstrip('/')}/chat-messages"
            chat_payload = {
                "query": req.query,
                "response_mode": "streaming",  # Dify Agent 应用仅支持 streaming，传 blocking 会返回 400
                "user": f"student_{req.student.student_id}",
                "conversation_id": req.conversation_id or "",
                "inputs": {
                    "grade": req.student.grade,
                    "major": req.student.major,
                    "campus": req.student.campus,
                    "free_time": req.student.free_time,
                },
            }

            saved_conv = bool(req.conversation_id)
            fallback_to_workflow = False

            async with client.stream("POST", chat_url, headers=headers, json=chat_payload) as resp:
                if resp.status_code != 200:
                    err_body = (await resp.aread()).decode("utf-8", errors="replace")
                    if mode == "auto" and resp.status_code == 400 and (
                        "not_chat_app" in err_body or "workflow" in err_body.lower()
                    ):
                        fallback_to_workflow = True
                    else:
                        err_evt = {"event": "error", "status": resp.status_code, "message": err_body}
                        yield f"data: {json.dumps(err_evt, ensure_ascii=False)}\n\n"
                        return
                else:
                    async for line in resp.aiter_lines():
                        if not line:
                            yield "\n"
                            continue

                        if not saved_conv and line.startswith("data:"):
                            try:
                                data_obj = json.loads(line.removeprefix("data:").strip())
                                conv_id = data_obj.get("conversation_id")
                                if conv_id:
                                    _save_chat_session_if_needed(req.student.student_id, conv_id, req.query)
                                    saved_conv = True
                            except json.JSONDecodeError:
                                pass

                        yield f"{line}\n"

            if fallback_to_workflow:
                async for chunk in _proxy_dify_workflow_stream(client, req, headers):
                    yield chunk
    except httpx.HTTPError as exc:
        err_evt = {"event": "error", "message": f"连接 Dify 服务异常: {exc}"}
        yield f"data: {json.dumps(err_evt, ensure_ascii=False)}\n\n"


@router.post("/club-chat", summary="Web 前端发起社团智能推荐对话（兼容 Dify Chatflow / Agent / Workflow 多轮对话）")
async def stream_club_recommendation_chat(req: ChatStreamRequest) -> StreamingResponse:
    key_missing = (not settings.dify_app_api_key) or settings.dify_app_api_key.startswith("app-replace")
    if key_missing and settings.dify_mock_stream_if_no_key:
        return StreamingResponse(_mock_dify_sse_stream(req), media_type="text/event-stream", headers=SSE_HEADERS)

    if key_missing:
        raise HTTPException(status_code=500, detail="服务端尚未配置有效的 DIFY_APP_API_KEY")

    return StreamingResponse(_proxy_dify_sse_stream(req), media_type="text/event-stream", headers=SSE_HEADERS)


@router.post("/chat-stop/{task_id}", summary="前端点击「停止生成」按钮中断当前 Dify 推理任务")
async def stop_dify_generation(task_id: str, student_id: str = "202601001") -> dict:
    if task_id.startswith("mock-task-"):
        return {"result": "success"}

    if task_id.startswith("wf-task-"):
        real_task_id = task_id.removeprefix("wf-task-")
        url = f"{settings.dify_base_url.rstrip('/')}/workflows/tasks/{real_task_id}/stop"
    else:
        url = f"{settings.dify_base_url.rstrip('/')}/chat-messages/{task_id}/stop"

    headers = {"Authorization": f"Bearer {settings.dify_app_api_key}"}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(url, headers=headers, json={"user": f"student_{student_id}"})
        if not resp.is_success:
            raise HTTPException(status_code=resp.status_code, detail=resp.text)
        return resp.json()


@router.post("/feedback", summary="回传学生对某次推荐结果的点赞/点踩反馈至 Dify 标注后台")
async def send_message_feedback(payload: MessageFeedbackIn) -> dict:
    if payload.message_id.startswith(("mock-msg-", "wf-msg-")):
        return {"result": "success", "mode": "workflow_or_mock"}

    url = f"{settings.dify_base_url.rstrip('/')}/messages/{payload.message_id}/feedbacks"
    headers = {"Authorization": f"Bearer {settings.dify_app_api_key}"}
    body = {"rating": payload.rating, "user": f"student_{payload.student_id}"}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(url, headers=headers, json=body)
        if not resp.is_success:
            raise HTTPException(status_code=resp.status_code, detail=resp.text)
        return resp.json()


@router.get("/sessions/{student_id}", summary="获取该学生的历史推荐对话会话列表")
def list_student_chat_sessions(student_id: str, db: Session = Depends(get_db)) -> list[dict]:
    sessions = db.scalars(
        select(ChatSession)
        .where(ChatSession.student_id == student_id)
        .order_by(ChatSession.updated_at.desc())
    ).all()
    return [
        {
            "conversation_id": s.dify_conversation_id,
            "title": s.title,
            "updated_at": s.updated_at,
        }
        for s in sessions
    ]
