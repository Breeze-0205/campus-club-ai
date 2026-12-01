from typing import Any
import requests
from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError


class CampusClubProvider(ToolProvider):
    """校验社团后端连接凭据；支持填写 'mock' 在无后端阶段直接调试。"""

    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        base_url = (credentials.get("backend_base_url") or "").strip()
        if not base_url:
            raise ToolProviderCredentialValidationError("请填写后端地址（本地测试可直接填写 mock）")

        if base_url.lower() == "mock":
            return

        if not (base_url.startswith("http://") or base_url.startswith("https://")):
            raise ToolProviderCredentialValidationError("后端地址必须为 mock 或以 http:// / https:// 开头")

        headers = {}
        api_key = (credentials.get("backend_api_key") or "").strip()
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

        try:
            resp = requests.get(f"{base_url.rstrip('/')}/api/health", headers=headers, timeout=5)
            if resp.status_code >= 500:
                raise ToolProviderCredentialValidationError(f"后端健康检查异常: HTTP {resp.status_code}")
        except requests.RequestException as exc:
            raise ToolProviderCredentialValidationError(f"无法连接到社团网站后端: {exc}") from exc
