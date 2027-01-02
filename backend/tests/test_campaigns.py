from datetime import datetime, timedelta, timezone
from tests.conftest import register_and_login, auth_headers, get_default_workspace_id
from app.core import campaign_engine as campaign_engine_module
from app.crud import whatsapp as whatsapp_crud
from app.models.whatsapp import WhatsAppConnectionStatus


def _create_contact(client, headers, workspace_id, name="Cliente"):
    return client.post(
        "/api/v1/crm/contacts",
        json={"workspace_id": workspace_id, "full_name": name, "phone": "+5511999990000"},
        headers=headers,
    ).json()


def _connect_whatsapp(db_session, user_id):
    connection = whatsapp_crud.get_or_create_connection(db_session, user_id)
    return whatsapp_crud.set_status(db_session, connection, WhatsAppConnectionStatus.CONNECTED, "5511900000000")


def test_create_campaign_creates_pending_recipients(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    c1 = _create_contact(client, headers, workspace_id, "Ana")
    c2 = _create_contact(client, headers, workspace_id, "Bruno")

    response = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Olá {{nome}}!",
            "contact_ids": [c1["id"], c2["id"]],
        },
        headers=headers,
    )
    assert response.status_code == 201
    campaign = response.json()
    assert campaign["status"] == "scheduled"
    assert campaign["pending_count"] == 2
    assert campaign["total_count"] == 2


def test_campaign_rejects_rate_limit_below_minimum(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    response = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Oi",
            "contact_ids": [contact["id"]],
            "rate_limit_seconds": 1,
        },
        headers=headers,
    )
    assert response.status_code == 422


def test_campaign_skips_opted_out_contact(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)
    client.put(f"/api/v1/crm/contacts/{contact['id']}", json={"opted_out": True}, headers=headers)

    response = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Oi",
            "contact_ids": [contact["id"]],
        },
        headers=headers,
    )
    campaign = response.json()
    assert campaign["pending_count"] == 0
    assert campaign["total_count"] == 1

    detail = client.get(f"/api/v1/crm/campaigns/{campaign['id']}", headers=headers).json()
    assert detail["recipients"][0]["status"] == "skipped"


def test_campaign_requires_workspace_membership(client):
    token_a = register_and_login(client)
    workspace_a = get_default_workspace_id(client, auth_headers(token_a))
    contact = _create_contact(client, auth_headers(token_a), workspace_a)

    token_b = register_and_login(client, email="b@rbm.com")
    response = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_a,
            "name": "Promo",
            "message_template": "Oi",
            "contact_ids": [contact["id"]],
        },
        headers=auth_headers(token_b),
    )
    assert response.status_code == 404


def test_process_campaigns_sends_one_message_per_tick_and_respects_rate_limit(client, db_session, monkeypatch):
    monkeypatch.setattr(campaign_engine_module, "SessionLocal", lambda: db_session)
    sent = []
    monkeypatch.setattr(
        campaign_engine_module, "_send_whatsapp_message", lambda user_id, jid, text: sent.append((jid, text))
    )

    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    user_id = client.get("/api/v1/users/me", headers=headers).json()["id"]
    _connect_whatsapp(db_session, user_id)

    c1 = _create_contact(client, headers, workspace_id, "Ana")
    c2 = _create_contact(client, headers, workspace_id, "Bruno")

    campaign = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Olá {{nome}}!",
            "contact_ids": [c1["id"], c2["id"]],
            "rate_limit_seconds": 30,
            "scheduled_at": (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat(),
        },
        headers=headers,
    ).json()

    campaign_engine_module.process_campaigns()
    assert len(sent) == 1
    assert sent[0][1] == f"Olá {c1['full_name']}!" or sent[0][1] == f"Olá {c2['full_name']}!"

    status_after_first = client.get(f"/api/v1/crm/campaigns/{campaign['id']}", headers=headers).json()
    assert status_after_first["status"] == "sending"
    assert status_after_first["sent_count"] == 1
    assert status_after_first["pending_count"] == 1

    # Ticking again immediately must not send the second recipient yet (rate limit).
    campaign_engine_module.process_campaigns()
    assert len(sent) == 1

    # Simulate the rate-limit window having elapsed, then tick again.
    from app.models.crm import Campaign
    db_campaign = db_session.query(Campaign).filter(Campaign.id == campaign["id"]).first()
    db_campaign.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=60)
    db_session.commit()

    campaign_engine_module.process_campaigns()
    assert len(sent) == 2

    # One more tick (past the rate limit again) is needed to notice there are
    # no pending recipients left and mark the campaign completed. Re-query
    # instead of reusing db_campaign: process_campaigns() closes the shared
    # test session, detaching any previously loaded instance.
    db_campaign = db_session.query(Campaign).filter(Campaign.id == campaign["id"]).first()
    db_campaign.last_sent_at = datetime.now(timezone.utc) - timedelta(seconds=60)
    db_session.commit()
    campaign_engine_module.process_campaigns()
    assert len(sent) == 2

    final = client.get(f"/api/v1/crm/campaigns/{campaign['id']}", headers=headers).json()
    assert final["status"] == "completed"
    assert final["sent_count"] == 2
    assert final["pending_count"] == 0


def test_process_campaigns_leaves_pending_when_whatsapp_not_connected(client, db_session, monkeypatch):
    monkeypatch.setattr(campaign_engine_module, "SessionLocal", lambda: db_session)
    sent = []
    monkeypatch.setattr(
        campaign_engine_module, "_send_whatsapp_message", lambda user_id, jid, text: sent.append((jid, text))
    )

    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    campaign = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Oi",
            "contact_ids": [contact["id"]],
        },
        headers=headers,
    ).json()

    campaign_engine_module.process_campaigns()
    assert sent == []
    status = client.get(f"/api/v1/crm/campaigns/{campaign['id']}", headers=headers).json()
    assert status["status"] == "sending"
    assert status["pending_count"] == 1


def test_cancel_campaign_skips_pending_recipients(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    campaign = client.post(
        "/api/v1/crm/campaigns",
        json={
            "workspace_id": workspace_id,
            "name": "Promo",
            "message_template": "Oi",
            "contact_ids": [contact["id"]],
        },
        headers=headers,
    ).json()

    response = client.post(f"/api/v1/crm/campaigns/{campaign['id']}/cancel", headers=headers)
    assert response.status_code == 200
    assert response.json()["status"] == "cancelled"
    assert response.json()["pending_count"] == 0

    detail = client.get(f"/api/v1/crm/campaigns/{campaign['id']}", headers=headers).json()
    assert detail["recipients"][0]["status"] == "skipped"
