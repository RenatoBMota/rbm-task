from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.api.access import require_workspace_member
from app.crud.crm import (
    get_contact, get_contacts, create_contact, update_contact, delete_contact,
    get_deal, get_deals, create_deal, update_deal, move_deal, delete_deal,
)
from app.models.user import User
from app.schemas.crm import (
    ContactCreate, ContactUpdate, ContactOut, DealCreate, DealUpdate, DealMove, DealOut,
)

router = APIRouter(prefix="/crm", tags=["crm"])


def _require_contact_access(db: Session, contact_id: int, user_id: int):
    contact = get_contact(db, contact_id)
    if not contact:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contato não encontrado")
    require_workspace_member(db, contact.workspace_id, user_id)
    return contact


def _require_deal_access(db: Session, deal_id: int, user_id: int):
    deal = get_deal(db, deal_id)
    if not deal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Negócio não encontrado")
    require_workspace_member(db, deal.workspace_id, user_id)
    return deal


@router.get("/contacts", response_model=list[ContactOut])
def list_contacts(
    workspace_id: int,
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return get_contacts(db, workspace_id, skip=skip, limit=limit)


@router.post("/contacts", response_model=ContactOut, status_code=status.HTTP_201_CREATED)
def create(
    contact_in: ContactCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, contact_in.workspace_id, current_user.id)
    return create_contact(db, contact_in)


@router.get("/contacts/{contact_id}", response_model=ContactOut)
def get(
    contact_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _require_contact_access(db, contact_id, current_user.id)


@router.put("/contacts/{contact_id}", response_model=ContactOut)
def update(
    contact_id: int,
    contact_in: ContactUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = _require_contact_access(db, contact_id, current_user.id)
    return update_contact(db, contact, contact_in)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete(
    contact_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    contact = _require_contact_access(db, contact_id, current_user.id)
    delete_contact(db, contact)


@router.get("/deals", response_model=list[DealOut])
def list_deals(
    workspace_id: int,
    contact_id: int | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, workspace_id, current_user.id)
    return get_deals(db, workspace_id, contact_id=contact_id)


@router.post("/deals", response_model=DealOut, status_code=status.HTTP_201_CREATED)
def create_deal_route(
    deal_in: DealCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_workspace_member(db, deal_in.workspace_id, current_user.id)
    contact = get_contact(db, deal_in.contact_id)
    if not contact or contact.workspace_id != deal_in.workspace_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contato não encontrado")
    return create_deal(db, deal_in)


@router.get("/deals/{deal_id}", response_model=DealOut)
def get_deal_route(
    deal_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return _require_deal_access(db, deal_id, current_user.id)


@router.put("/deals/{deal_id}", response_model=DealOut)
def update_deal_route(
    deal_id: int,
    deal_in: DealUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    deal = _require_deal_access(db, deal_id, current_user.id)
    return update_deal(db, deal, deal_in)


@router.patch("/deals/{deal_id}/move", response_model=DealOut)
def move_deal_route(
    deal_id: int,
    move_in: DealMove,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    deal = _require_deal_access(db, deal_id, current_user.id)
    return move_deal(db, deal, move_in.stage, move_in.position)


@router.delete("/deals/{deal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_deal_route(
    deal_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    deal = _require_deal_access(db, deal_id, current_user.id)
    delete_deal(db, deal)
