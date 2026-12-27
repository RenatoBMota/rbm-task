import base64
import logging
import uuid
from datetime import datetime, timezone
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core import storage
from app.models.whatsapp import WhatsAppConnection, WhatsAppMessage, WhatsAppConnectionStatus

logger = logging.getLogger("rbm.whatsapp")


def _store_media(connection_id: int, media_data_base64: str, media_mime_type: str | None) -> str | None:
    try:
        data = base64.b64decode(media_data_base64)
        object_key = f"whatsapp/{connection_id}/{uuid.uuid4().hex}"
        storage.upload_file(object_key, data, media_mime_type)
        return object_key
    except Exception:
        # The message itself is still worth keeping even if the media upload
        # fails (e.g. MinIO unreachable) - it just won't show the media.
        logger.exception("failed to store WhatsApp media for connection %s", connection_id)
        return None


def get_connection(db: Session, user_id: int) -> WhatsAppConnection | None:
    return db.query(WhatsAppConnection).filter(WhatsAppConnection.user_id == user_id).first()


def get_or_create_connection(db: Session, user_id: int) -> WhatsAppConnection:
    connection = get_connection(db, user_id)
    if connection:
        return connection
    connection = WhatsAppConnection(user_id=user_id, status=WhatsAppConnectionStatus.DISCONNECTED)
    db.add(connection)
    db.commit()
    db.refresh(connection)
    return connection


def set_status(
    db: Session, connection: WhatsAppConnection, status: WhatsAppConnectionStatus, phone_number: str | None = None
) -> WhatsAppConnection:
    connection.status = status
    if phone_number:
        connection.phone_number = phone_number
    if status == WhatsAppConnectionStatus.CONNECTED and not connection.connected_at:
        connection.connected_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(connection)
    return connection


def reset_connection(db: Session, connection: WhatsAppConnection) -> WhatsAppConnection:
    connection.status = WhatsAppConnectionStatus.DISCONNECTED
    connection.phone_number = None
    connection.connected_at = None
    db.commit()
    db.refresh(connection)
    return connection


def add_message(
    db: Session,
    connection_id: int,
    chat_jid: str,
    chat_name: str,
    sender_name: str,
    text: str,
    whatsapp_timestamp: datetime,
    is_from_me: bool = False,
    wa_message_id: str | None = None,
    media_type: str | None = None,
    media_data_base64: str | None = None,
    media_mime_type: str | None = None,
    media_filename: str | None = None,
) -> WhatsAppMessage:
    media_object_key = _store_media(connection_id, media_data_base64, media_mime_type) if media_data_base64 else None
    message = WhatsAppMessage(
        connection_id=connection_id,
        chat_jid=chat_jid,
        chat_name=chat_name,
        sender_name=sender_name,
        text=text,
        whatsapp_timestamp=whatsapp_timestamp,
        is_from_me=is_from_me,
        wa_message_id=wa_message_id,
        delivery_status="sent" if is_from_me else None,
        media_type=media_type if media_object_key else None,
        media_object_key=media_object_key,
        media_mime_type=media_mime_type if media_object_key else None,
        media_filename=media_filename,
    )
    db.add(message)
    db.commit()
    db.refresh(message)
    return message


def update_delivery_status(db: Session, connection_id: int, wa_message_id: str, delivery_status: str) -> None:
    # Status updates can arrive before the message row itself is committed, or
    # for a message we never stored (e.g. historical backfill) - a no-op is
    # the right outcome in both cases, not an error.
    db.query(WhatsAppMessage).filter(
        WhatsAppMessage.connection_id == connection_id,
        WhatsAppMessage.wa_message_id == wa_message_id,
    ).update({"delivery_status": delivery_status})
    db.commit()


def bulk_add_historical_messages(db: Session, connection_id: int, entries: list[dict]) -> None:
    # Historical backfill (from the initial WhatsApp pairing sync) - marked
    # already read since these predate the user opening the app, unlike a
    # genuinely new incoming message.
    objects = [
        WhatsAppMessage(
            connection_id=connection_id,
            chat_jid=entry["chat_jid"],
            chat_name=entry["chat_name"],
            sender_name=entry["sender"],
            text=entry["text"],
            whatsapp_timestamp=entry["whatsapp_timestamp"],
            is_from_me=entry["is_from_me"],
            is_read=True,
        )
        for entry in entries
    ]
    db.add_all(objects)
    db.commit()


def get_recent_messages(db: Session, connection_id: int, chat_jid: str, limit: int = 50) -> list[WhatsAppMessage]:
    messages = (
        db.query(WhatsAppMessage)
        .filter(WhatsAppMessage.connection_id == connection_id, WhatsAppMessage.chat_jid == chat_jid)
        .order_by(WhatsAppMessage.whatsapp_timestamp.desc())
        .limit(limit)
        .all()
    )
    return list(reversed(messages))


_MEDIA_PREVIEW_LABELS = {
    "image": "📷 Imagem",
    "video": "🎥 Vídeo",
    "sticker": "🖼️ Figurinha",
    "audio": "🎵 Áudio",
    "document": "📄 Documento",
}


def _preview_text(message: WhatsAppMessage | None) -> str | None:
    if not message:
        return None
    if message.text:
        return message.text
    if message.media_type:
        return _MEDIA_PREVIEW_LABELS.get(message.media_type, "[mídia]")
    return message.text


def get_chat_summaries(db: Session, connection_id: int) -> list[dict]:
    rows = (
        db.query(
            WhatsAppMessage.chat_jid,
            WhatsAppMessage.chat_name,
            func.max(WhatsAppMessage.whatsapp_timestamp).label("last_at"),
        )
        .filter(WhatsAppMessage.connection_id == connection_id)
        .group_by(WhatsAppMessage.chat_jid, WhatsAppMessage.chat_name)
        .order_by(func.max(WhatsAppMessage.whatsapp_timestamp).desc())
        .all()
    )
    summaries = []
    for row in rows:
        last_message = (
            db.query(WhatsAppMessage)
            .filter(WhatsAppMessage.connection_id == connection_id, WhatsAppMessage.chat_jid == row.chat_jid)
            .order_by(WhatsAppMessage.whatsapp_timestamp.desc())
            .first()
        )
        unread_count = (
            db.query(WhatsAppMessage)
            .filter(
                WhatsAppMessage.connection_id == connection_id,
                WhatsAppMessage.chat_jid == row.chat_jid,
                WhatsAppMessage.is_read == False,
                WhatsAppMessage.is_from_me == False,
            )
            .count()
        )
        summaries.append(
            {
                "jid": row.chat_jid,
                "name": row.chat_name,
                "last_message_text": _preview_text(last_message),
                "last_message_at": row.last_at,
                "unread_count": unread_count,
            }
        )
    return summaries


def mark_chat_read(db: Session, connection_id: int, chat_jid: str) -> None:
    db.query(WhatsAppMessage).filter(
        WhatsAppMessage.connection_id == connection_id,
        WhatsAppMessage.chat_jid == chat_jid,
        WhatsAppMessage.is_read == False,
        WhatsAppMessage.is_from_me == False,
    ).update({"is_read": True})
    db.commit()


def _delete_media_objects(object_keys: list[str]) -> None:
    for object_key in object_keys:
        try:
            storage.delete_file(object_key)
        except Exception:
            logger.warning("failed to delete WhatsApp media object %s", object_key)


def delete_message_by_wa_id(db: Session, connection_id: int, wa_message_id: str) -> None:
    # "Delete for everyone" arrives after the original message was already
    # stored (or not at all, if it's never seen again in this process) - a
    # no-op when there's nothing to delete is the right outcome either way.
    query = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.connection_id == connection_id,
        WhatsAppMessage.wa_message_id == wa_message_id,
    )
    object_keys = [row[0] for row in query.filter(WhatsAppMessage.media_object_key.isnot(None)).with_entities(WhatsAppMessage.media_object_key)]
    query.delete()
    db.commit()
    _delete_media_objects(object_keys)


def delete_chat_messages(db: Session, connection_id: int, chat_jid: str) -> None:
    query = db.query(WhatsAppMessage).filter(
        WhatsAppMessage.connection_id == connection_id, WhatsAppMessage.chat_jid == chat_jid
    )
    object_keys = [row[0] for row in query.filter(WhatsAppMessage.media_object_key.isnot(None)).with_entities(WhatsAppMessage.media_object_key)]
    query.delete()
    db.commit()
    _delete_media_objects(object_keys)


def get_messages_by_ids(db: Session, connection_id: int, message_ids: list[int]) -> list[WhatsAppMessage]:
    return (
        db.query(WhatsAppMessage)
        .filter(WhatsAppMessage.connection_id == connection_id, WhatsAppMessage.id.in_(message_ids))
        .order_by(WhatsAppMessage.whatsapp_timestamp)
        .all()
    )


def count_unprocessed(db: Session, connection_id: int) -> int:
    return (
        db.query(WhatsAppMessage)
        .filter(
            WhatsAppMessage.connection_id == connection_id,
            WhatsAppMessage.is_processed == False,
            WhatsAppMessage.is_from_me == False,
        )
        .count()
    )


def mark_processed(db: Session, messages: list[WhatsAppMessage]) -> None:
    for message in messages:
        message.is_processed = True
    db.commit()
