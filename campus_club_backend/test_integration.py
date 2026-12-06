import json
import os

os.environ["DATABASE_URL"] = "sqlite:///./test_campus_clubs.db"
os.environ["DIFY_PLUGIN_SECRET"] = "test-plugin-secret"
os.environ["DIFY_MOCK_STREAM_IF_NO_KEY"] = "true"

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402


def run_tests() -> None:
    if os.path.exists("test_campus_clubs.db"):
        os.remove("test_campus_clubs.db")

    auth_headers = {"Authorization": "Bearer test-plugin-secret"}

    with TestClient(app) as client:
        # 1. 校验未携带密钥被拦截，携带正确密钥通过健康检查
        r_unauth = client.get("/api/health")
        assert r_unauth.status_code == 401, r_unauth.text

        r_health = client.get("/api/health", headers=auth_headers)
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        # 2. Dify 插件拉取全量社团数据（应包含全部 127 个北邮真实社团）
        r_clubs = client.get("/api/dify-tools/clubs", headers=auth_headers)
        assert r_clubs.status_code == 200
        clubs = r_clubs.json()["clubs"]
        assert len(clubs) == 127, f"Expected 127 BUPT clubs, got {len(clubs)}"
        robo = next(c for c in clubs if c["club_id"] == "bupt_club_010")
        initial_quota = robo["remaining_quota"]

        # 3. Dify 插件提交报名意向单 -> 扣减名额 + 防重复投递
        r_apply1 = client.post(
            "/api/dify-tools/clubs/apply",
            headers=auth_headers,
            json={"club_id": "bupt_club_010", "student_id": "20260188", "reason": "熟悉嵌入式与C++"},
        )
        assert r_apply1.status_code == 200, r_apply1.text
        data1 = r_apply1.json()
        assert data1["status"] == "submitted"
        assert data1["remaining_quota"] == initial_quota - 1

        # 重复提交同一社团不重复扣减名额
        r_apply2 = client.post(
            "/api/dify-tools/clubs/apply",
            headers=auth_headers,
            json={"club_id": "bupt_club_010", "student_id": "20260188", "reason": "再次提交"},
        )
        assert r_apply2.status_code == 200
        assert r_apply2.json()["status"] == "already_applied"
        assert r_apply2.json()["remaining_quota"] == initial_quota - 1

        # 4. Web 前端个人中心可查到刚才由 Dify Agent 提交的报名记录
        r_my_apps = client.get("/api/students/20260188/applications")
        assert r_my_apps.status_code == 200
        my_apps = r_my_apps.json()
        assert len(my_apps) == 1
        assert my_apps[0]["source"] == "dify_agent"

        # 5. Web 前端调用 BFF SSE 流式推荐接口并自动持久化会话
        with client.stream(
            "POST",
            "/api/ai/club-chat",
            json={
                "query": "推荐适合大一计算机专业的竞赛社团",
                "conversation_id": "",
                "student": {
                    "student_id": "20260188",
                    "grade": "大一",
                    "major": "计算机科学与技术",
                    "campus": "沙河校区",
                    "free_time": "周六全天",
                },
            },
        ) as stream_resp:
            assert stream_resp.status_code == 200
            assert stream_resp.headers["x-accel-buffering"] == "no"
            events = []
            for line in stream_resp.iter_lines():
                if line.startswith("data:"):
                    events.append(json.loads(line.removeprefix("data:").strip()))
            event_types = [e["event"] for e in events]
            assert "agent_thought" in event_types
            assert "agent_message" in event_types
            assert event_types[-1] == "message_end"

        r_sessions = client.get("/api/ai/sessions/20260188")
        assert r_sessions.status_code == 200
        assert len(r_sessions.json()) == 1

    if os.path.exists("test_campus_clubs.db"):
        os.remove("test_campus_clubs.db")
    print("ALL_FASTAPI_INTEGRATION_TESTS_PASSED")


if __name__ == "__main__":
    run_tests()
