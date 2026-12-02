from fastapi import Header, HTTPException, status
from app.config import settings


def verify_dify_plugin_secret(authorization: str | None = Header(default=None)) -> None:
    """
    校验来自 Dify 自定义插件（campus_club_plugin）或自定义工具的内部 Bearer 密钥。
    若 .env 中未配置 DIFY_PLUGIN_SECRET，则默认放行方便本地快速联调。
    """
    expected = settings.dify_plugin_secret.strip()
    if not expected:
        return

    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token for Dify plugin endpoint",
        )

    token = authorization.removeprefix("Bearer ").strip()
    if token != expected:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid Dify plugin secret",
        )
