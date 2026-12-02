from collections.abc import Generator
from datetime import datetime, timezone
from typing import Any
import requests
from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage


class ClubQuickApplyTool(Tool):
    """提交社团预报名意向单；支持 mock 本地闭环演练与真实 Web 后端 POST。"""

    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage]:
        club_id = str(tool_parameters.get("club_id", "")).strip()
        student_id = str(tool_parameters.get("student_identifier", "")).strip()
        intro_note = str(tool_parameters.get("intro_note", "")).strip()

        if not club_id or not student_id:
            yield self.create_text_message("缺少 club_id 或学生学号/姓名，无法提交报名。")
            return

        base_url = (self.runtime.credentials.get("backend_base_url") or "mock").strip()
        if base_url.lower() == "mock":
            ticket_no = f"MOCK-{int(datetime.now(timezone.utc).timestamp())}"
            yield self.create_json_message({
                "status": "submitted",
                "mode": "mock",
                "application_no": ticket_no,
                "club_id": club_id,
                "student_identifier": student_id,
                "next_step": "请在社团网站「个人中心 -> 我的招新投递」查看面试时间通知。",
            })
            return

        headers = {"Content-Type": "application/json"}
        api_key = (self.runtime.credentials.get("backend_api_key") or "").strip()
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        try:
            resp = requests.post(
                f"{base_url.rstrip('/')}/api/dify-tools/clubs/apply",
                json={
                    "club_id": club_id,
                    "student_id": student_id,
                    "reason": intro_note,
                },
                headers=headers,
                timeout=8,
            )
            resp.raise_for_status()
            yield self.create_json_message(resp.json())
        except requests.RequestException as exc:
            yield self.create_text_message(f"提交社团报名请求失败: {exc}")
