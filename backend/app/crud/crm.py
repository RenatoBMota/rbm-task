from datetime import datetime, timezone
from sqlalchemy.orm import Session
from app.models.crm import Contact, ContactSource, Deal, DealStage
from app.schemas.crm import ContactCreate, ContactUpdate, DealCreate, DealUpdate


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
