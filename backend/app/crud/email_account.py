from datetime import datetime, timezone
from sqlalchemy.orm import Session
from app.core import crypto
from app.models.email_account import EmailAccount, EmailMessage, EmailAccountStatus


def get_account(db: Session, user_id: int) -> EmailAccount | None:
    return db.query(EmailAccount).filter(EmailAccount.user_id == user_id).first()


def upsert_account(db: Session, user_id: int, data: dict) -> EmailAccount:
    account = get_account(db, user_id)
    if account:
        account.imap_host = data["imap_host"]
        account.imap_port = data["imap_port"]
        account.imap_use_ssl = data["imap_use_ssl"]
        account.smtp_host = data["smtp_host"]
        account.smtp_port = data["smtp_port"]
        account.smtp_encryption = data["smtp_encryption"]
        account.username = data["username"]
        if data.get("password"):
            account.password_encrypted = crypto.encrypt(data["password"])
        account.display_name = data.get("display_name")
        # Credentials changed - force a fresh connection test on next poll.
        account.last_uid = None
    else:
        account = EmailAccount(
            user_id=user_id,
            imap_host=data["imap_host"],
            imap_port=data["imap_port"],
            imap_use_ssl=data["imap_use_ssl"],
            smtp_host=data["smtp_host"],
            smtp_port=data["smtp_port"],
            smtp_encryption=data["smtp_encryption"],
            username=data["username"],
            password_encrypted=crypto.encrypt(data["password"]),
            display_name=data.get("display_name"),
        )
        db.add(account)
    db.commit()
    db.refresh(account)
    return account


def set_status(db: Session, account: EmailAccount, status: EmailAccountStatus, error: str | None = None) -> EmailAccount:
    account.status = status
    account.last_error = error
    db.commit()
    db.refresh(account)
    return account


def set_sync_cursor(db: Session, account: EmailAccount, last_uid: int | None) -> None:
    account.last_uid = last_uid
    account.last_synced_at = datetime.now(timezone.utc)
    db.commit()


def delete_account(db: Session, account: EmailAccount) -> None:
    db.delete(account)
    db.commit()


def add_messages(db: Session, account_id: int, entries: list[dict]) -> int:
    if not entries:
        return 0
    existing_uids = {
        row[0]
        for row in db.query(EmailMessage.uid)
        .filter(EmailMessage.account_id == account_id, EmailMessage.uid.in_([e["uid"] for e in entries]))
        .all()
    }
    objects = [
        EmailMessage(
            account_id=account_id,
            uid=entry["uid"],
            from_name=entry.get("from_name"),
            from_address=entry["from_address"],
            subject=entry["subject"],
            snippet=entry["snippet"],
            received_at=entry["received_at"],
        )
        for entry in entries
        if entry["uid"] not in existing_uids
    ]
    if objects:
        db.add_all(objects)
        db.commit()
    return len(objects)


def get_recent_messages(db: Session, account_id: int, limit: int = 100) -> list[EmailMessage]:
    return (
        db.query(EmailMessage)
        .filter(EmailMessage.account_id == account_id)
        .order_by(EmailMessage.received_at.desc())
        .limit(limit)
        .all()
    )


def mark_all_read(db: Session, account_id: int) -> None:
    db.query(EmailMessage).filter(
        EmailMessage.account_id == account_id, EmailMessage.is_read == False
    ).update({"is_read": True})
    db.commit()


def count_unread(db: Session, account_id: int) -> int:
    return (
        db.query(EmailMessage)
        .filter(EmailMessage.account_id == account_id, EmailMessage.is_read == False)
        .count()
    )


def get_messages_by_ids(db: Session, account_id: int, message_ids: list[int]) -> list[EmailMessage]:
    return (
        db.query(EmailMessage)
        .filter(EmailMessage.account_id == account_id, EmailMessage.id.in_(message_ids))
        .order_by(EmailMessage.received_at)
        .all()
    )


def mark_processed(db: Session, messages: list[EmailMessage]) -> None:
    for message in messages:
        message.is_processed = True
    db.commit()
