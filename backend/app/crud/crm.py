from datetime import datetime, timezone
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.models.crm import (
    Contact, ContactSource, Deal, DealStage, Campaign, CampaignRecipient, CampaignStatus, RecipientStatus,
)
from app.schemas.crm import ContactCreate, ContactUpdate, DealCreate, DealUpdate, CampaignCreate


def get_contact(db: Session, contact_id: int) -> Contact | None:
    return db.query(Contact).filter(Contact.id == contact_id).first()


def upsert_whatsapp_contact(
    db: Session, workspace_id: int, full_name: str, whatsapp_jid: str | None
) -> Contact:
    query = db.query(Contact).filter(Contact.workspace_id == workspace_id)
    contact = (
        query.filter(Contact.whatsapp_jid == whatsapp_jid).first()
        if whatsapp_jid
        else query.filter(Contact.source == ContactSource.WHATSAPP, Contact.full_name == full_name).first()
    )
    if contact:
        if contact.full_name != full_name and whatsapp_jid:
            contact.full_name = full_name
            db.commit()
            db.refresh(contact)
        return contact

    contact = Contact(
        workspace_id=workspace_id,
        full_name=full_name,
        phone=whatsapp_jid.split("@")[0] if whatsapp_jid else None,
        whatsapp_jid=whatsapp_jid,
        source=ContactSource.WHATSAPP,
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


def get_contacts(db: Session, workspace_id: int, skip: int = 0, limit: int = 100) -> list[Contact]:
    return (
        db.query(Contact)
        .filter(Contact.workspace_id == workspace_id)
        .order_by(Contact.full_name)
        .offset(skip)
        .limit(limit)
        .all()
    )


def create_contact(db: Session, contact_in: ContactCreate) -> Contact:
    contact = Contact(**contact_in.model_dump())
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


def update_contact(db: Session, contact: Contact, contact_in: ContactUpdate) -> Contact:
    for field, value in contact_in.model_dump(exclude_unset=True).items():
        setattr(contact, field, value)
    db.commit()
    db.refresh(contact)
    return contact


def delete_contact(db: Session, contact: Contact) -> None:
    db.delete(contact)
    db.commit()


def get_deal(db: Session, deal_id: int) -> Deal | None:
    return db.query(Deal).filter(Deal.id == deal_id).first()


def get_deals(db: Session, workspace_id: int, contact_id: int | None = None) -> list[Deal]:
    query = db.query(Deal).filter(Deal.workspace_id == workspace_id)
    if contact_id:
        query = query.filter(Deal.contact_id == contact_id)
    return query.order_by(Deal.stage, Deal.position).all()


def create_deal(db: Session, deal_in: DealCreate) -> Deal:
    data = deal_in.model_dump()
    max_position = (
        db.query(Deal)
        .filter(Deal.workspace_id == data["workspace_id"], Deal.stage == data["stage"])
        .count()
    )
    deal = Deal(**data, position=max_position)
    db.add(deal)
    db.commit()
    db.refresh(deal)
    return deal


def update_deal(db: Session, deal: Deal, deal_in: DealUpdate) -> Deal:
    update_data = deal_in.model_dump(exclude_unset=True)
    became_closed = update_data.get("stage") in (DealStage.WON, DealStage.LOST) and deal.stage not in (
        DealStage.WON, DealStage.LOST,
    )
    became_reopened = deal.stage in (DealStage.WON, DealStage.LOST) and update_data.get(
        "stage"
    ) not in (None, DealStage.WON, DealStage.LOST)
    for field, value in update_data.items():
        setattr(deal, field, value)
    if became_closed:
        deal.closed_at = datetime.now(timezone.utc)
    elif became_reopened:
        deal.closed_at = None
    db.commit()
    db.refresh(deal)
    return deal


def move_deal(db: Session, deal: Deal, stage: DealStage, position: int) -> Deal:
    previous_stage = deal.stage
    siblings = (
        db.query(Deal)
        .filter(Deal.workspace_id == deal.workspace_id, Deal.stage == stage, Deal.id != deal.id)
        .order_by(Deal.position)
        .all()
    )
    siblings.insert(min(position, len(siblings)), deal)
    for index, sibling in enumerate(siblings):
        sibling.stage = stage
        sibling.position = index
    if stage in (DealStage.WON, DealStage.LOST) and previous_stage not in (DealStage.WON, DealStage.LOST):
        deal.closed_at = datetime.now(timezone.utc)
    elif stage not in (DealStage.WON, DealStage.LOST) and previous_stage in (DealStage.WON, DealStage.LOST):
        deal.closed_at = None
    db.commit()
    db.refresh(deal)
    return deal


def delete_deal(db: Session, deal: Deal) -> None:
    db.delete(deal)
    db.commit()


def get_campaign(db: Session, campaign_id: int) -> Campaign | None:
    return db.query(Campaign).filter(Campaign.id == campaign_id).first()


def get_campaigns(db: Session, workspace_id: int) -> list[Campaign]:
    return (
        db.query(Campaign)
        .filter(Campaign.workspace_id == workspace_id)
        .order_by(Campaign.created_at.desc())
        .all()
    )


def get_campaign_counts(db: Session, campaign_id: int) -> dict:
    rows = (
        db.query(CampaignRecipient.status, func.count(CampaignRecipient.id))
        .filter(CampaignRecipient.campaign_id == campaign_id)
        .group_by(CampaignRecipient.status)
        .all()
    )
    by_status = {status: count for status, count in rows}
    sent = by_status.get(RecipientStatus.SENT, 0)
    failed = by_status.get(RecipientStatus.FAILED, 0)
    skipped = by_status.get(RecipientStatus.SKIPPED, 0)
    pending = by_status.get(RecipientStatus.PENDING, 0)
    return {
        "total_count": sent + failed + skipped + pending,
        "sent_count": sent,
        "failed_count": failed,
        "pending_count": pending,
    }


def create_campaign(db: Session, campaign_in: CampaignCreate, created_by_id: int) -> Campaign:
    contacts = (
        db.query(Contact)
        .filter(Contact.workspace_id == campaign_in.workspace_id, Contact.id.in_(campaign_in.contact_ids))
        .all()
    )
    campaign = Campaign(
        workspace_id=campaign_in.workspace_id,
        name=campaign_in.name,
        message_template=campaign_in.message_template,
        rate_limit_seconds=campaign_in.rate_limit_seconds,
        scheduled_at=campaign_in.scheduled_at or datetime.now(timezone.utc),
        created_by_id=created_by_id,
    )
    db.add(campaign)
    db.flush()
    for contact in contacts:
        db.add(
            CampaignRecipient(
                campaign_id=campaign.id,
                contact_id=contact.id,
                status=RecipientStatus.SKIPPED if contact.opted_out else RecipientStatus.PENDING,
                error="Contato optou por não receber campanhas." if contact.opted_out else None,
            )
        )
    db.commit()
    db.refresh(campaign)
    return campaign


def cancel_campaign(db: Session, campaign: Campaign) -> Campaign:
    campaign.status = CampaignStatus.CANCELLED
    db.query(CampaignRecipient).filter(
        CampaignRecipient.campaign_id == campaign.id, CampaignRecipient.status == RecipientStatus.PENDING
    ).update({"status": RecipientStatus.SKIPPED, "error": "Campanha cancelada."})
    db.commit()
    db.refresh(campaign)
    return campaign


def delete_campaign(db: Session, campaign: Campaign) -> None:
    db.delete(campaign)
    db.commit()
