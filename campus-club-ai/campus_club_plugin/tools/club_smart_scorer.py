from collections.abc import Generator
from typing import Any
import requests
from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

SAMPLE_CLUBS: list[dict[str, Any]] = [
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
    },
]


def _normalize_slots(raw: str) -> set[str]:
    if not raw:
        return set()
    for sep in ["，", "、", ";", "；", "/"]:
        raw = raw.replace(sep, ",")
    return {item.strip() for item in raw.split(",") if item.strip()}


class ClubSmartScorerTool(Tool):
    """确定性执行「课表时间冲突过滤 + 校区核验 + 多维兴趣加权打分」。"""

    def _fetch_clubs(self) -> list[dict[str, Any]]:
        base_url = (self.runtime.credentials.get("backend_base_url") or "mock").strip()
        if base_url.lower() == "mock":
            return SAMPLE_CLUBS

        headers = {}
        api_key = (self.runtime.credentials.get("backend_api_key") or "").strip()
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        resp = requests.get(f"{base_url.rstrip('/')}/api/dify-tools/clubs", headers=headers, timeout=8)
        resp.raise_for_status()
        return resp.json().get("clubs", [])

    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage]:
        keywords = _normalize_slots(str(tool_parameters.get("interest_keywords", "")))
        busy_slots = _normalize_slots(str(tool_parameters.get("busy_slots", "")))
        campus = str(tool_parameters.get("campus", "")).strip()
        beginner_only = bool(tool_parameters.get("beginner_only", False))

        try:
            clubs = self._fetch_clubs()
        except requests.RequestException as exc:
            yield self.create_text_message(f"获取社团候选库失败: {exc}")
            return

        ranked: list[dict[str, Any]] = []
        filtered_conflicts: list[dict[str, str]] = []

        for club in clubs:
            if club.get("remaining_quota", 0) <= 0:
                continue
            if campus and campus not in club.get("campus", []):
                continue

            club_slots = set(club.get("slots", []))
            conflicts = sorted(club_slots & busy_slots)
            if conflicts:
                filtered_conflicts.append({
                    "club_name": club["name"],
                    "conflict_slots": "、".join(conflicts),
                })
                continue

            if beginner_only and not club.get("beginner_friendly", True):
                continue

            # 多维加权打分：兴趣标签匹配(65分) + 零基础友好度(15分) + 名额健康度(20分)
            club_tags = set(club.get("tags", []))
            matched_tags = [
                kw for kw in keywords
                if any(kw in t or t in kw for t in club_tags) or kw in club["category"]
            ]
            tag_score = min(65, len(matched_tags) * 24) if keywords else 40
            beginner_score = 15 if club.get("beginner_friendly") else 6
            quota_score = 20 if club.get("remaining_quota", 0) >= 10 else 12
            total_score = min(99, tag_score + beginner_score + quota_score)

            ranked.append({
                "club_id": club["club_id"],
                "name": club["name"],
                "category": club["category"],
                "match_score": total_score,
                "matched_tags": matched_tags,
                "activity_slots": club.get("slots", []),
                "beginner_friendly": club.get("beginner_friendly", True),
                "remaining_quota": club.get("remaining_quota", 0),
                "fee": club.get("fee", 0),
            })

        ranked.sort(key=lambda item: item["match_score"], reverse=True)

        yield self.create_json_message({
            "recommended_candidates": ranked[:5],
            "excluded_due_to_schedule_conflict": filtered_conflicts,
            "total_evaluated": len(clubs),
        })
