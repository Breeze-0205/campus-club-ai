from datetime import datetime, timezone
from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Club(Base):
    """校园社团主表（同时服务 Web 门户展示与 Dify 插件实时检索）。"""

    __tablename__ = "clubs"

    club_id: Mapped[str] = mapped_column(String(64), primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    campus: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    slots: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    tags: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    beginner_friendly: Mapped[bool] = mapped_column(Boolean, default=True)
    remaining_quota: Mapped[int] = mapped_column(Integer, default=30)
    fee: Mapped[int] = mapped_column(Integer, default=0)
    cover_url: Mapped[str] = mapped_column(String(255), default="")
    summary: Mapped[str] = mapped_column(Text, default="")
    achievements: Mapped[str] = mapped_column(Text, default="")
    dify_document_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class ClubApplication(Base):
    """学生社团预报名意向单（可通过 Web 按钮或 Dify 对话插件写入）。"""

    __tablename__ = "club_applications"
    __table_args__ = (UniqueConstraint("club_id", "student_id", name="uq_club_student"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    application_no: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    club_id: Mapped[str] = mapped_column(String(64), ForeignKey("clubs.club_id"), nullable=False, index=True)
    student_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    reason: Mapped[str] = mapped_column(Text, default="")
    source: Mapped[str] = mapped_column(String(32), default="dify_agent")  # dify_agent | web_portal
    status: Mapped[str] = mapped_column(String(32), default="pending_interview")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ChatSession(Base):
    """网站登录学生与 Dify conversation_id 的持久化绑定表。"""

    __tablename__ = "chat_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    student_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    dify_conversation_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), default="社团智能推荐咨询")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class ChatMessageLog(Base):
    """对话历史消息记录表（为 Dify Workflow 模式的 inputs.query + inputs.history 提供服务端多轮记忆）。"""

    __tablename__ = "chat_message_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    conversation_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    student_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    user_query: Mapped[str] = mapped_column(Text, nullable=False)
    assistant_answer: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
