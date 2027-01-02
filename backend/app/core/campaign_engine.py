import logging
import re
from datetime import datetime, timezone
import httpx
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.database import SessionLocal
from app.crud import crm as crm_crud
from app.crud import whatsapp as whatsapp_crud
from app.models.crm import Campaign, CampaignRecipient, CampaignStatus, RecipientStatus
from app.models.whatsapp import WhatsAppConnectionStatus

logger = logging.getLogger("rbm.campaign_engine")

_SEND_TIMEOUT = 10.0


def _as_aware_utc(dt: datetime) -> datetime:
    # SQLite (used in tests) silently drops tzinfo on round-trip even for
    # DateTime(timezone=True) columns; Postgres never does. Treat a naive
    # value as UTC rather than letting datetime subtraction raise.
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _render_message(template: str, contact) -> str:
    return (
        template.replace("{{nome}}", contact.full_name)
        .replace("{{empresa}}", contact.company or "")
        .replace("{{email}}", contact.email or "")
    )


def _jid_for_contact(contact) -> str | None:
    if contact.whatsapp_jid:
        return contact.whatsapp_jid
    if contact.phone:
        digits = re.sub(r"\D", "", contact.phone)
        if digits:
            return f"{digits}@s.whatsapp.net"
    return None


def _send_whatsapp_message(user_id: int, jid: str, text: str) -> None:
    response = httpx.post(
        f"{settings.WHATSAPP_SERVICE_URL}/send/{user_id}",
        json={"jid": jid, "text": text},
        timeout=_SEND_TIMEOUT,
    )
    response.raise_for_status()


def _process_one_recipient(db: Session, campaign: Campaign, recipient: CampaignRecipient) -> None:
    contact = recipient.contact
    jid = _jid_for_contact(contact)
    if not jid:
        recipient.status = RecipientStatus.FAILED
        recipient.error = "Contato sem telefone de WhatsApp."
        return

    try:
        _send_whatsapp_message(campaign.created_by_id, jid, _render_message(campaign.message_template, contact))
        recipient.status = RecipientStatus.SENT
        recipient.sent_at = datetime.now(timezone.utc)
    except Exception as exc:  # noqa: BLE001 — recorded per-recipient, not raised
        recipient.status = RecipientStatus.FAILED
        recipient.error = str(exc)[:500]


def process_campaigns() -> None:
    db = SessionLocal()
    try:
        now = datetime.now(timezone.utc)

        due = (
            db.query(Campaign)
            .filter(Campaign.status == CampaignStatus.SCHEDULED, Campaign.scheduled_at <= now)
            .all()
        )
        for campaign in due:
            campaign.status = CampaignStatus.SENDING
            campaign.started_at = now
        if due:
            db.commit()

        sending = db.query(Campaign).filter(Campaign.status == CampaignStatus.SENDING).all()
        for campaign in sending:
            if campaign.last_sent_at:
                elapsed = (now - _as_aware_utc(campaign.last_sent_at)).total_seconds()
                if elapsed < campaign.rate_limit_seconds:
                    continue

            recipient = (
                db.query(CampaignRecipient)
                .filter(
                    CampaignRecipient.campaign_id == campaign.id,
                    CampaignRecipient.status == RecipientStatus.PENDING,
                )
                .order_by(CampaignRecipient.id)
                .first()
            )
            if not recipient:
                campaign.status = CampaignStatus.COMPLETED
                campaign.completed_at = now
                db.commit()
                continue

            connection = whatsapp_crud.get_connection(db, campaign.created_by_id)
            if not connection or connection.status != WhatsAppConnectionStatus.CONNECTED:
                # WhatsApp isn't connected right now — leave the recipient pending and
                # retry on the next tick instead of marking the campaign as failed.
                continue

            _process_one_recipient(db, campaign, recipient)
            campaign.last_sent_at = datetime.now(timezone.utc)
            db.commit()
    except Exception:
        logger.exception("Falha ao processar campanhas de disparo")
    finally:
        db.close()
