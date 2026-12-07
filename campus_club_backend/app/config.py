from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "sqlite:///./campus_clubs.db"
    dify_base_url: str = "http://127.0.0.1/v1"
    dify_app_api_key: str = ""
    # auto: 自动兼容 Chatflow/Agent (/chat-messages) 与 Workflow (/workflows/run)；也可显式设为 chat 或 workflow
    dify_app_mode: str = "auto"
    # Workflow 模式下是否同时传入 inputs.history（若你的「用户输入」节点添加了选填 history 变量，自动支持多轮上下文）
    dify_workflow_pass_history: bool = True
    dify_mock_stream_if_no_key: bool = True
    dify_plugin_secret: str = ""
    dify_dataset_id: str = ""
    dify_dataset_api_key: str = ""
    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origin_list(self) -> list[str]:
        return [item.strip() for item in self.cors_origins.split(",") if item.strip()]


settings = Settings()
