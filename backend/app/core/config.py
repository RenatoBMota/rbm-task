from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    APP_NAME: str = "RBM TASK"
    VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"

    DATABASE_URL: str
    REDIS_URL: str = "redis://localhost:6379/0"

    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "rbmadmin"
    MINIO_SECRET_KEY: str = "rbmminiopass"
    MINIO_BUCKET: str = "rbm-files"
    MINIO_SECURE: bool = False
    # Public URL prefix (reachable from the browser, e.g.
    # https://task.example.com/storage) that nginx proxies through to MinIO's
    # internal address. Without this, presigned download URLs point at
    # MINIO_ENDPOINT directly, which is normally a docker-network-only host
    # the browser can never reach.
    PUBLIC_STORAGE_URL: str | None = None

    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_USE_TLS: bool = True
    SMTP_FROM_EMAIL: str = "no-reply@rbmtask.com"
    SMTP_FROM_NAME: str = "RBM TASK"

    CORS_ORIGINS: list[str] = ["http://localhost:3000"]

    ANTHROPIC_API_KEY: str | None = None
    ANTHROPIC_MODEL: str = "claude-haiku-4-5-20251001"

    WHATSAPP_SERVICE_URL: str = "http://whatsapp:4000"
    WHATSAPP_WEBHOOK_SECRET: str | None = None

    EMAIL_CREDENTIALS_SECRET_KEY: str | None = None
    EMAIL_POLL_INTERVAL_MINUTES: int = 3

    class Config:
        env_file = ".env"
        case_sensitive = True


settings = Settings()
