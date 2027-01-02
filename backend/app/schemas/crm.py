from datetime import datetime
from pydantic import BaseModel, Field
from app.models.crm import ContactSource, DealStage, CampaignStatus, RecipientStatus, MIN_CAMPAIGN_RATE_LIMIT_SECONDS
from app.schemas.label import LabelOut


class ContactBase(BaseModel):
    full_name: str
    phone: str | None = None
    email: str | None = None
    company: str | None = None
    notes: str | None = None
    owner_id: int | None = None


class ContactCreate(ContactBase):
    workspace_id: int


class ContactUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    email: str | None = None
    company: str | None = None
    notes: str | None = None
    owner_id: int | None = None
    opted_out: bool | None = None


class ContactOut(ContactBase):
    id: int
    workspace_id: int
    source: ContactSource
    whatsapp_jid: str | None
    opted_out: bool
    created_at: datetime
    updated_at: datetime
    labels: list[LabelOut] = []

    model_config = {"from_attributes": True}


class DealBase(BaseModel):
    title: str
    value: float = 0
    expected_close_date: datetime | None = None
    assignee_id: int | None = None


class DealCreate(DealBase):
    workspace_id: int
    contact_id: int
    stage: DealStage = DealStage.NEW


class DealUpdate(BaseModel):
    title: str | None = None
    value: float | None = None
    expected_close_date: datetime | None = None
    assignee_id: int | None = None
    stage: DealStage | None = None


class DealMove(BaseModel):
    stage: DealStage
    position: int


class DealOut(DealBase):
    id: int
    workspace_id: int
    contact_id: int
    stage: DealStage
    position: int
    closed_at: datetime | None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class CampaignCreate(BaseModel):
    workspace_id: int
    name: str
    message_template: str = Field(min_length=1)
    contact_ids: list[int] = Field(min_length=1)
    rate_limit_seconds: int = Field(default=20, ge=MIN_CAMPAIGN_RATE_LIMIT_SECONDS)
    scheduled_at: datetime | None = None


class CampaignRecipientOut(BaseModel):
    id: int
    contact_id: int
    status: RecipientStatus
    sent_at: datetime | None
    error: str | None

    model_config = {"from_attributes": True}


class CampaignOut(BaseModel):
    id: int
    workspace_id: int
    name: str
    message_template: str
    status: CampaignStatus
    rate_limit_seconds: int
    scheduled_at: datetime
    created_by_id: int
    started_at: datetime | None
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime
    total_count: int = 0
    sent_count: int = 0
    failed_count: int = 0
    pending_count: int = 0

    model_config = {"from_attributes": True}


class CampaignDetailOut(CampaignOut):
    recipients: list[CampaignRecipientOut] = []
