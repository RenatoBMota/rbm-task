from datetime import datetime, timezone
from tests.conftest import register_and_login, auth_headers, get_default_workspace_id, create_project
import app.api.v1.email as email_module
from app.crud import email_account as email_crud

ACCOUNT_PAYLOAD = {
    "imap_host": "imap.locaweb.com.br",
    "imap_port": 993,
    "imap_use_ssl": True,
    "smtp_host": "smtp.locaweb.com.br",
    "smtp_port": 587,
    "smtp_encryption": "starttls",
    "username": "renato@example.com.br",
    "password": "s3nh4-super-secreta",
    "display_name": "Renato Mota",
}


def _save_account(client, headers, monkeypatch):
    monkeypatch.setattr(email_module.email_imap, "test_connection", lambda *a, **k: None)
    return client.put("/api/v1/email/account", json=ACCOUNT_PAYLOAD, headers=headers)


def test_save_account_validates_and_encrypts_password(client, monkeypatch, db_session):
    token = register_and_login(client)
    headers = auth_headers(token)

    response = _save_account(client, headers, monkeypatch)
    assert response.status_code == 200
    body = response.json()
    assert body["username"] == "renato@example.com.br"
    assert body["status"] == "connected"
    assert "password" not in body

    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    account = email_crud.get_account(db_session, user_id)
    assert account.password_encrypted != ACCOUNT_PAYLOAD["password"]


def test_save_account_without_password_keeps_existing_one(client, monkeypatch, db_session):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    original_encrypted = email_crud.get_account(db_session, user_id).password_encrypted

    update_payload = {**ACCOUNT_PAYLOAD, "password": "", "display_name": "Novo Nome"}
    response = client.put("/api/v1/email/account", json=update_payload, headers=headers)
    assert response.status_code == 200
    assert response.json()["display_name"] == "Novo Nome"

    db_session.expire_all()
    assert email_crud.get_account(db_session, user_id).password_encrypted == original_encrypted


def test_save_account_without_password_fails_for_new_account(client, monkeypatch):
    token = register_and_login(client)
    headers = auth_headers(token)
    monkeypatch.setattr(email_module.email_imap, "test_connection", lambda *a, **k: None)

    response = client.put(
        "/api/v1/email/account", json={**ACCOUNT_PAYLOAD, "password": ""}, headers=headers
    )
    assert response.status_code == 400


def test_save_account_rejects_bad_credentials(client, monkeypatch):
    token = register_and_login(client)
    headers = auth_headers(token)

    def fail(*a, **k):
        raise email_module.email_imap.EmailConnectionError("usuário ou senha inválidos")

    monkeypatch.setattr(email_module.email_imap, "test_connection", fail)
    response = client.put("/api/v1/email/account", json=ACCOUNT_PAYLOAD, headers=headers)
    assert response.status_code == 400


def test_messages_round_trip_and_mark_read(client, monkeypatch, db_session):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    account = email_crud.get_account(db_session, user_id)

    email_crud.add_messages(db_session, account.id, [
        {
            "uid": 1, "from_name": "Fornecedor X", "from_address": "contato@fornecedorx.com",
            "subject": "Orçamento de material", "snippet": "Segue orçamento solicitado.",
            "received_at": datetime(2026, 12, 20, tzinfo=timezone.utc),
        },
    ])

    first = client.get("/api/v1/email/messages", headers=headers)
    assert first.status_code == 200
    assert len(first.json()) == 1
    assert first.json()[0]["is_read"] is False
    assert first.json()[0]["subject"] == "Orçamento de material"

    second = client.get("/api/v1/email/messages", headers=headers)
    assert second.json()[0]["is_read"] is True


def test_add_messages_deduplicates_by_uid(db_session, client, monkeypatch):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    account = email_crud.get_account(db_session, user_id)

    entry = {
        "uid": 7, "from_name": "A", "from_address": "a@a.com", "subject": "Oi",
        "snippet": "texto", "received_at": datetime.now(timezone.utc),
    }
    inserted_first = email_crud.add_messages(db_session, account.id, [entry])
    inserted_second = email_crud.add_messages(db_session, account.id, [entry])
    assert inserted_first == 1
    assert inserted_second == 0


def test_send_requires_account(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    response = client.post(
        "/api/v1/email/send",
        json={"to": "a@a.com", "subject": "Oi", "body": "Mensagem"},
        headers=headers,
    )
    assert response.status_code == 404


def test_send_calls_smtp_module(client, monkeypatch):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)

    calls = []
    monkeypatch.setattr(
        email_module.email_imap, "send_via_account",
        lambda account, to, subject, body: calls.append((to, subject, body)),
    )

    response = client.post(
        "/api/v1/email/send",
        json={"to": "fornecedor@x.com", "subject": "Pedido", "body": "Favor confirmar"},
        headers=headers,
    )
    assert response.status_code == 204
    assert calls == [("fornecedor@x.com", "Pedido", "Favor confirmar")]


def test_delete_account_cascades_messages(client, monkeypatch, db_session):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    account = email_crud.get_account(db_session, user_id)
    email_crud.add_messages(db_session, account.id, [{
        "uid": 1, "from_name": "A", "from_address": "a@a.com", "subject": "Oi",
        "snippet": "texto", "received_at": datetime.now(timezone.utc),
    }])

    response = client.delete("/api/v1/email/account", headers=headers)
    assert response.status_code == 204
    assert client.get("/api/v1/email/account", headers=headers).json() is None
    assert client.get("/api/v1/email/messages", headers=headers).json() == []


def test_analyze_uses_shared_extraction_and_marks_processed(client, monkeypatch, db_session):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    project = create_project(client, headers, workspace_id, name="Compras")
    _save_account(client, headers, monkeypatch)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    account = email_crud.get_account(db_session, user_id)
    email_crud.add_messages(db_session, account.id, [{
        "uid": 1, "from_name": "Fornecedor X", "from_address": "contato@fornecedorx.com",
        "subject": "Orçamento de material", "snippet": "Precisamos aprovar até sexta.",
        "received_at": datetime.now(timezone.utc),
    }])
    message_id = client.get("/api/v1/email/messages", headers=headers).json()[0]["id"]

    captured_text = {}

    def fake_suggest(db, workspace_id_arg, text):
        captured_text["text"] = text
        return [{
            "title": "Aprovar orçamento de material", "description": None, "priority": "P2",
            "due_date": None, "estimated_minutes": None,
            "suggested_project_id": project["id"], "suggested_project_name": project["name"],
        }]

    monkeypatch.setattr(email_module, "suggest_tasks_for_workspace", fake_suggest)

    response = client.post(
        "/api/v1/email/analyze",
        json={"workspace_id": workspace_id, "message_ids": [message_id]},
        headers=headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body) == 1
    assert body[0]["title"] == "Aprovar orçamento de material"
    assert "Fornecedor X" in captured_text["text"]

    db_session.expire_all()
    assert email_crud.get_messages_by_ids(db_session, account.id, [message_id])[0].is_processed is True


def test_analyze_requires_workspace_membership(client, monkeypatch):
    token = register_and_login(client)
    headers = auth_headers(token)
    _save_account(client, headers, monkeypatch)

    response = client.post(
        "/api/v1/email/analyze",
        json={"workspace_id": 999999, "message_ids": [1]},
        headers=headers,
    )
    assert response.status_code in (403, 404)
