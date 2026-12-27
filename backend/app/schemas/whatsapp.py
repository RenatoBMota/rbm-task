from datetime import datetime
from pydantic import BaseModel, Field


class WhatsAppStatusOut(BaseModel):
    status: str
    phone_number: str | None
    pending_message_count: int


class WhatsAppQrOut(BaseModel):
    qr: str | None


class WhatsAppChatSummary(BaseModel):
    jid: str
    name: str
    last_message_text: str | None = None
    last_message_at: datetime | None = None
    unread_count: int = 0


class WhatsAppMessageOut(BaseModel):
    id: int
    chat_jid: str
    chat_name: str
    sender_name: str
    text: str
    whatsapp_timestamp: datetime
    is_from_me: bool
    is_read: bool
    is_processed: bool
    delivery_status: str | None = None
    media_type: str | None = None
    media_mime_type: str | None = None
    media_filename: str | None = None
    media_url: str | None = None  # computed from media_object_key at response time, not stored

    model_config = {"from_attributes": True}


class WhatsAppSendRequest(BaseModel):
    chat_jid: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=8000)


class WhatsAppAnalyzeRequest(BaseModel):
    workspace_id: int
    message_ids: list[int] = Field(min_length=1)


class WhatsAppWebhookMessage(BaseModel):
    user_id: int
    chat_jid: str
    chat_name: str
    sender: str
    # Empty only for a pure-media message with no caption - the whatsapp
    # service never forwards a message with neither text nor media.
    text: str = Field(default="", max_length=8000)
    timestamp: int
    from_me: bool = False
    wa_message_id: str | None = None
    media_type: str | None = None
    media_data_base64: str | None = None
    media_mime_type: str | None = None
    media_filename: str | None = None


class WhatsAppWebhookStatus(BaseModel):
    user_id: int
    wa_message_id: str
    status: str


class WhatsAppWebhookRevoke(BaseModel):
    user_id: int
    wa_message_id: str
