from datetime import timedelta
from io import BytesIO
from urllib.parse import urlsplit, urlunsplit
from minio import Minio
from app.core.config import settings

_client = Minio(
    settings.MINIO_ENDPOINT,
    access_key=settings.MINIO_ACCESS_KEY,
    secret_key=settings.MINIO_SECRET_KEY,
    secure=settings.MINIO_SECURE,
)


def ensure_bucket() -> None:
    if not _client.bucket_exists(settings.MINIO_BUCKET):
        _client.make_bucket(settings.MINIO_BUCKET)


def upload_file(object_key: str, data: bytes, content_type: str | None) -> None:
    ensure_bucket()
    _client.put_object(
        settings.MINIO_BUCKET,
        object_key,
        BytesIO(data),
        length=len(data),
        content_type=content_type or "application/octet-stream",
    )


def get_presigned_download_url(object_key: str, expires_minutes: int = 15) -> str:
    url = _client.presigned_get_object(
        settings.MINIO_BUCKET, object_key, expires=timedelta(minutes=expires_minutes)
    )
    if settings.PUBLIC_STORAGE_URL:
        # The URL above is signed against MINIO_ENDPOINT (e.g. "minio:9000"),
        # a docker-network-only address - swap in the public, nginx-proxied
        # host/path while keeping the path and signed query string untouched,
        # since nginx forwards to MinIO with the same internal Host header
        # the signature was computed against.
        internal = urlsplit(url)
        public = urlsplit(settings.PUBLIC_STORAGE_URL)
        url = urlunsplit((public.scheme, public.netloc, f"{public.path.rstrip('/')}{internal.path}", internal.query, ""))
    return url


def delete_file(object_key: str) -> None:
    _client.remove_object(settings.MINIO_BUCKET, object_key)
