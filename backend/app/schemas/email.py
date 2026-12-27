from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field, EmailStr

SmtpEncryption = Literal["none", "starttls", "ssl_tls"]


class EmailAccountIn(BaseModel):
    imap_host: str = Field(min_length=1, max_length=255)
    imap_port: int = Field(default=993, ge=1, le=65535)
    imap_use_ssl: bool = True
    smtp_host: str = Field(min_length=1, max_length=255)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_encryption: SmtpEncryption = "starttls"
    username: str = Field(min_length=1, max_length=255)
    password: str | None = Field(default=None, max_length=512)
    display_name: str | None = None


class EmailAccountOut(BaseModel):
    imap_host: str
    imap_port: int
    imap_use_ssl: bool
    smtp_host: str
    smtp_port: int
    smtp_encryption: SmtpEncryption
    username: str
    display_name: str | None
    status: str
    last_error: str | None
    last_synced_at: datetime | None

    model_config = {"from_attributes": True}


class EmailMessageOut(BaseModel):
    id: int
    from_name: str | None
    from_address: str
    subject: str
    snippet: str
    received_at: datetime
    is_read: bool
    is_processed: bool

    model_config = {"from_attributes": True}


class EmailAnalyzeRequest(BaseModel):
    workspace_id: int
    message_ids: list[int] = Field(min_length=1)


class EmailSendRequest(BaseModel):
    to: EmailStr
    subject: str = Field(min_length=1, max_length=255)
    body: str = Field(min_length=1, max_length=20000)
