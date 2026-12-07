from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


# === 社团信息结构（严格对齐 Dify 插件 campus_club_plugin 返回格式） ===
class ClubPluginItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    club_id: str
    name: str
    category: str
    campus: list[str]
    slots: list[str]
    tags: list[str]
    beginner_friendly: bool
    remaining_quota: int
    fee: int


class ClubDetailOut(ClubPluginItem):
    cover_url: str = ""
    summary: str = ""
    achievements: str = ""
    updated_at: datetime | None = None


class ClubCreateOrUpdateIn(BaseModel):
    club_id: str = Field(..., examples=["club_ai_006"])
    name: str = Field(..., examples=["生成式 AI 创客社"])
    category: str = Field(..., examples=["科技学术"])
    campus: list[str] = Field(default_factory=lambda: ["主校区"])
    slots: list[str] = Field(default_factory=lambda: ["周三下午"])
    tags: list[str] = Field(default_factory=lambda: ["AI", "大模型", "编程", "黑客松"])
    beginner_friendly: bool = True
    remaining_quota: int = 30
    fee: int = 0
    cover_url: str = ""
    summary: str = ""
    achievements: str = ""


# === 社团报名请求与响应 ===
class ClubApplyIn(BaseModel):
    club_id: str = Field(..., description="目标社团唯一 ID，如 club_robo_001")
    student_id: str = Field(..., description="学生学号或唯一标识")
    reason: str = Field(default="", description="报名意向说明或自我介绍")


class ClubApplyOut(BaseModel):
    status: str
    application_no: str
    club_id: str
    club_name: str
    student_id: str
    remaining_quota: int
    next_step: str


class ClubCancelIn(BaseModel):
    club_id: str = Field(..., description="要取消报名的目标社团唯一 ID，如 bupt_club_010")
    student_id: str = Field(..., description="学生学号或唯一标识")


class ClubCancelOut(BaseModel):
    status: str
    application_no: str
    club_id: str
    club_name: str
    student_id: str
    remaining_quota: int
    message: str


class ApplicationRecordOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    application_no: str
    club_id: str
    student_id: str
    reason: str
    source: str
    status: str
    created_at: datetime


# === Web 前端调用 AI 推荐对话 BFF 请求结构 ===
class StudentProfileContext(BaseModel):
    student_id: str = Field(default="202601001", description="当前网站登录学生学号")
    grade: str = Field(default="大一", description="年级")
    major: str = Field(default="计算机科学与技术", description="专业")
    campus: str = Field(default="主校区", description="所在校区")
    free_time: str = Field(default="", description="空闲时段，如 周日晚,周六全天")


class ChatStreamRequest(BaseModel):
    query: str = Field(..., min_length=1, description="学生输入的提问内容")
    conversation_id: str = Field(default="", description="多轮对话 ID，首轮留空")
    student: StudentProfileContext = Field(default_factory=StudentProfileContext)


class MessageFeedbackIn(BaseModel):
    message_id: str
    rating: str = Field(..., pattern="^(like|dislike)$")
    student_id: str = "202601001"
