from tests.conftest import register_and_login, auth_headers, get_default_workspace_id


def _create_contact(client, headers, workspace_id, name="Cliente"):
    return client.post(
        "/api/v1/crm/contacts", json={"workspace_id": workspace_id, "full_name": name}, headers=headers
    ).json()


def _create_deal(client, headers, workspace_id, contact_id, title="Negócio", value=1000):
    return client.post(
        "/api/v1/crm/deals",
        json={"workspace_id": workspace_id, "contact_id": contact_id, "title": title, "value": value},
        headers=headers,
    ).json()


def test_crm_recap_counts_won_lost_and_conversion_rate(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    won_a = _create_deal(client, headers, workspace_id, contact["id"], "Won A", 1000)
    won_b = _create_deal(client, headers, workspace_id, contact["id"], "Won B", 2000)
    lost = _create_deal(client, headers, workspace_id, contact["id"], "Lost", 500)

    client.put(f"/api/v1/crm/deals/{won_a['id']}", json={"stage": "won"}, headers=headers)
    client.put(f"/api/v1/crm/deals/{won_b['id']}", json={"stage": "won"}, headers=headers)
    client.put(f"/api/v1/crm/deals/{lost['id']}", json={"stage": "lost"}, headers=headers)

    response = client.get(
        f"/api/v1/reports/workspaces/{workspace_id}/crm-recap", params={"period": "weekly"}, headers=headers
    )
    assert response.status_code == 200
    data = response.json()
    assert data["deals_created"] == 3
    assert data["deals_won"] == 2
    assert data["deals_lost"] == 1
    assert data["won_value"] == 3000
    assert data["conversion_rate"] == round(2 / 3 * 100, 1)


def test_crm_recap_conversion_rate_is_zero_with_no_closed_deals(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)
    _create_deal(client, headers, workspace_id, contact["id"])

    response = client.get(
        f"/api/v1/reports/workspaces/{workspace_id}/crm-recap", params={"period": "weekly"}, headers=headers
    )
    data = response.json()
    assert data["deals_won"] == 0
    assert data["deals_lost"] == 0
    assert data["conversion_rate"] == 0.0
    assert data["won_value"] == 0.0


def test_crm_recap_pipeline_by_stage_is_current_snapshot(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)
    contact = _create_contact(client, headers, workspace_id)

    d1 = _create_deal(client, headers, workspace_id, contact["id"], "D1")
    _create_deal(client, headers, workspace_id, contact["id"], "D2")
    client.put(f"/api/v1/crm/deals/{d1['id']}", json={"stage": "proposal"}, headers=headers)

    response = client.get(
        f"/api/v1/reports/workspaces/{workspace_id}/crm-recap", params={"period": "weekly"}, headers=headers
    )
    by_stage = {row["stage"]: row["count"] for row in response.json()["pipeline_by_stage"]}
    assert by_stage["new"] == 1
    assert by_stage["proposal"] == 1
    assert by_stage["won"] == 0
    assert by_stage["lost"] == 0


def test_crm_recap_requires_workspace_membership(client):
    token_a = register_and_login(client, email="a@rbm.com")
    workspace_a = get_default_workspace_id(client, auth_headers(token_a))

    token_b = register_and_login(client, email="b@rbm.com")
    response = client.get(
        f"/api/v1/reports/workspaces/{workspace_a}/crm-recap", headers=auth_headers(token_b)
    )
    assert response.status_code == 404


def test_crm_recap_rejects_invalid_period(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)

    response = client.get(
        f"/api/v1/reports/workspaces/{workspace_id}/crm-recap", params={"period": "yearly"}, headers=headers
    )
    assert response.status_code == 400
