from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user
from app.api.access import require_workspace_member
from app.core import email_imap, crypto
from app.core.crypto import CredentialsNotConfiguredError
from app.core.ai_task_extraction import suggest_tasks_for_workspace, AiNotConfiguredError, AiRequestError
from app.crud import email_account as email_crud
from app.models.email_account import EmailAccountStatus
from app.models.user import User
from app.schemas.email import (
    EmailAccountIn, EmailAccountOut, EmailMessageOut, EmailAnalyzeRequest, EmailSendRequest,
)
from app.schemas.ai_tasks import TaskSuggestionOut

router = APIRouter(prefix="/email", tags=["email"])


def _require_account(db: Session, user_id: int):
    account = email_crud.get_account(db, user_id)
    if not account:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Nenhuma conta de e-mail configurada.")
    return account


@router.get("/account", response_model=EmailAccountOut | None)
def get_account(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return email_crud.get_account(db, current_user.id)


@router.put("/account", response_model=EmailAccountOut)
def save_account(
    body: EmailAccountIn, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    existing = email_crud.get_account(db, current_user.id)
    password = body.password
    if not password:
        if not existing:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Senha é obrigatória.")
        try:
            password = crypto.decrypt(existing.password_encrypted)
        except CredentialsNotConfiguredError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))

    try:
        email_imap.test_connection(body.imap_host, body.imap_port, body.imap_use_ssl, body.username, password)
    except CredentialsNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    except email_imap.EmailConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    account = email_crud.upsert_account(db, current_user.id, body.model_dump())
    account = email_crud.set_status(db, account, EmailAccountStatus.CONNECTED)
    return account


@router.delete("/account", status_code=status.HTTP_204_NO_CONTENT)
def remove_account(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    account = email_crud.get_account(db, current_user.id)
    if account:
        email_crud.delete_account(db, account)


@router.get("/messages", response_model=list[EmailMessageOut])
def list_messages(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    account = email_crud.get_account(db, current_user.id)
    if not account:
        return []
    messages = email_crud.get_recent_messages(db, account.id)
    # Snapshot the response before marking read - a bulk UPDATE's default
    # synchronize_session="evaluate" mutates these same loaded ORM objects in
    # place, which would otherwise make every message look already-read by
    # the time FastAPI serializes the (still just-returned) list below.
    result = [EmailMessageOut.model_validate(m) for m in messages]
    email_crud.mark_all_read(db, account.id)
    return result


@router.post("/send", status_code=status.HTTP_204_NO_CONTENT)
def send_email(
    body: EmailSendRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    account = _require_account(db, current_user.id)
    try:
        email_imap.send_via_account(account, body.to, body.subject, body.body)
    except CredentialsNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    except email_imap.EmailConnectionError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))


@router.post("/analyze", response_model=list[TaskSuggestionOut])
def analyze_messages(
    body: EmailAnalyzeRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    require_workspace_member(db, body.workspace_id, current_user.id)
    account = _require_account(db, current_user.id)

    messages = email_crud.get_messages_by_ids(db, account.id, body.message_ids)
    if not messages:
        return []

    text = "\n\n".join(f"[{m.from_name or m.from_address}] {m.subject}\n{m.snippet}" for m in messages)
    try:
        suggestions = suggest_tasks_for_workspace(db, body.workspace_id, text)
    except AiNotConfiguredError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc))
    except AiRequestError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))

    email_crud.mark_processed(db, messages)
    return suggestions
