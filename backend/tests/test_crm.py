from tests.conftest import register_and_login, auth_headers, get_default_workspace_id


def _create_contact(client, headers, workspace_id, name="Cliente 1", **overrides):
    payload = {"workspace_id": workspace_id, "full_name": name, **overrides}
    return client.post("/api/v1/crm/contacts", json=payload, headers=headers).json()


def test_create_and_list_contacts(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)

    contact = _create_contact(client, headers, workspace_id, phone="+5511999990000")
    assert contact["full_name"] == "Cliente 1"
    assert contact["source"] == "manual"

    response = client.get("/api/v1/crm/contacts", params={"workspace_id": workspace_id}, headers=headers)
    assert response.status_code == 200
    assert len(response.json()) == 1


def test_contact_requires_workspace_membership(client):
    token_a = register_and_login(client)
    workspace_a = get_default_workspace_id(client, auth_headers(token_a))

    token_b = register_and_login(client, email="b@rbm.com")
    response = client.post(
        "/api/v1/crm/contacts",
        json={"workspace_id": workspace_a, "full_name": "Intruso"},
        headers=auth_headers(token_b),
    )
    assert response.status_code == 404


def test_update_and_delete_contact(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    response = client.put(
        f"/api/v1/crm/contacts/{contact['id']}", json={"company": "Acme"}, headers=headers
    )
    assert response.status_code == 200
    assert response.json()["company"] == "Acme"

    response = client.delete(f"/api/v1/crm/contacts/{contact['id']}", headers=headers)
    assert response.status_code == 204
    response = client.get("/api/v1/crm/contacts", params={"workspace_id": workspace_id}, headers=headers)
    assert response.json() == []


def test_create_deal_defaults_to_new_stage_and_position(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    deal = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact["id"], "title": "Negócio 1", "value": 1000},
        headers=headers,
    ).json()
    assert deal["stage"] == "new"
    assert deal["position"] == 0
    assert deal["closed_at"] is None


def test_deal_requires_contact_in_same_workspace(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_a = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_a)

    other_workspace = client.post(
        "/api/v1/workspaces", json={"name": "Outra área"}, headers=headers
    ).json()

    response = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": other_workspace["id"], "contact_id": contact["id"], "title": "X"},
        headers=headers,
    )
    assert response.status_code == 404


def test_move_deal_reorders_siblings_and_sets_closed_at(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    deal1 = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact["id"], "title": "D1"},
        headers=headers,
    ).json()
    deal2 = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact["id"], "title": "D2"},
        headers=headers,
    ).json()

    response = client.patch(
        f"/api/v1/crm/deals/{deal2['id']}/move", json={"stage": "won", "position": 0}, headers=headers
    )
    assert response.status_code == 200
    body = response.json()
    assert body["stage"] == "won"
    assert body["closed_at"] is not None

    deals = client.get("/api/v1/crm/deals", params={"workspace_id": workspace_id}, headers=headers).json()
    new_stage_deal = next(d for d in deals if d["id"] == deal1["id"])
    assert new_stage_deal["stage"] == "new"
    assert new_stage_deal["position"] == 0


def test_reopening_a_deal_clears_closed_at(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)
    deal = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact["id"], "title": "D1"},
        headers=headers,
    ).json()

    client.patch(f"/api/v1/crm/deals/{deal['id']}/move", json={"stage": "lost", "position": 0}, headers=headers)
    response = client.put(f"/api/v1/crm/deals/{deal['id']}", json={"stage": "contacted"}, headers=headers)
    assert response.status_code == 200
    assert response.json()["closed_at"] is None


def test_list_deals_filtered_by_contact(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact1 = _create_contact(client, headers, workspace_id, name="C1")
    contact2 = _create_contact(client, headers, workspace_id, name="C2")
    client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact1["id"], "title": "D1"},
        headers=headers,
    )
    client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact2["id"], "title": "D2"},
        headers=headers,
    )

    response = client.get(
        "/api/v1/crm/deals", params={"workspace_id": workspace_id, "contact_id": contact1["id"]}, headers=headers
    )
    assert response.status_code == 200
    assert len(response.json()) == 1
    assert response.json()[0]["title"] == "D1"


def test_delete_deal(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)
    deal = client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact["id"], "title": "D1"},
        headers=headers,
    ).json()

    response = client.delete(f"/api/v1/crm/deals/{deal['id']}", headers=headers)
    assert response.status_code == 204
    response = client.get("/api/v1/crm/deals", params={"workspace_id": workspace_id}, headers=headers)
    assert response.json() == []
