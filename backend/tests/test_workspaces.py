from datetime import datetime, timedelta, timezone
from tests.conftest import register_and_login, auth_headers, get_default_workspace_id, create_project


def test_register_creates_default_workspace(client):
    token = register_and_login(client)
    headers = auth_headers(token)

    response = client.get("/api/v1/workspaces", headers=headers)
    assert response.status_code == 200
    workspaces = response.json()
    assert len(workspaces) == 1
    assert workspaces[0]["my_role"] == "owner"


def test_create_workspace(client):
    token = register_and_login(client)
    headers = auth_headers(token)

    response = client.post("/api/v1/workspaces", json={"name": "Loja Online"}, headers=headers)
    assert response.status_code == 201
    assert response.json()["my_role"] == "owner"

    workspaces = client.get("/api/v1/workspaces", headers=headers).json()
    assert len(workspaces) == 2


def test_owner_can_add_and_remove_member(client):
    owner_token = register_and_login(client, email="owner@rbm.com")
    owner_headers = auth_headers(owner_token)
    register_and_login(client, email="colleague@rbm.com")
    workspace_id = get_default_workspace_id(client, owner_headers)

    add = client.post(
        f"/api/v1/workspaces/{workspace_id}/members",
        json={"email": "colleague@rbm.com", "role": "member"},
        headers=owner_headers,
    )
    assert add.status_code == 201
    member_id = add.json()["id"]

    members = client.get(f"/api/v1/workspaces/{workspace_id}/members", headers=owner_headers).json()
    assert len(members) == 2

    remove = client.delete(
        f"/api/v1/workspaces/{workspace_id}/members/{member_id}", headers=owner_headers
    )
    assert remove.status_code == 204


def test_member_added_can_see_workspace_projects(client):
    owner_token = register_and_login(client, email="owner@rbm.com")
    owner_headers = auth_headers(owner_token)
    member_token = register_and_login(client, email="colleague@rbm.com")
    member_headers = auth_headers(member_token)
    workspace_id = get_default_workspace_id(client, owner_headers)

    client.post(
        f"/api/v1/workspaces/{workspace_id}/members",
        json={"email": "colleague@rbm.com", "role": "member"},
        headers=owner_headers,
    )

    project = create_project(client, owner_headers, workspace_id, name="Projeto Compartilhado")

    listing = client.get(
        "/api/v1/projects", params={"workspace_id": workspace_id}, headers=member_headers
    )
    assert listing.status_code == 200
    assert any(p["id"] == project["id"] for p in listing.json())


def test_non_member_cannot_see_workspace_projects(client):
    owner_token = register_and_login(client, email="owner@rbm.com")
    owner_headers = auth_headers(owner_token)
    outsider_token = register_and_login(client, email="outsider@rbm.com")
    outsider_headers = auth_headers(outsider_token)
    workspace_id = get_default_workspace_id(client, owner_headers)

    project = create_project(client, owner_headers, workspace_id, name="Privado")

    response = client.get(f"/api/v1/projects/{project['id']}", headers=outsider_headers)
    assert response.status_code == 404

    listing = client.get(
        "/api/v1/projects", params={"workspace_id": workspace_id}, headers=outsider_headers
    )
    assert listing.status_code == 404


def test_workspace_member_sees_all_tasks_in_project_board(client):
    owner_token = register_and_login(client, email="owner@rbm.com")
    owner_headers = auth_headers(owner_token)
    member_token = register_and_login(client, email="colleague@rbm.com")
    member_headers = auth_headers(member_token)
    workspace_id = get_default_workspace_id(client, owner_headers)

    client.post(
        f"/api/v1/workspaces/{workspace_id}/members",
        json={"email": "colleague@rbm.com", "role": "member"},
        headers=owner_headers,
    )
    project = create_project(client, owner_headers, workspace_id, name="Projeto")
    task = client.post(
        "/api/v1/tasks", json={"title": "Tarefa do owner", "project_id": project["id"]},
        headers=owner_headers,
    ).json()

    board = client.get(
        "/api/v1/tasks/board", params={"project_id": project["id"]}, headers=member_headers
    )
    assert board.status_code == 200
    assert any(t["id"] == task["id"] for t in board.json())

    detail = client.get(f"/api/v1/tasks/{task['id']}", headers=member_headers)
    assert detail.status_code == 200


def test_non_owner_cannot_delete_workspace(client):
    owner_token = register_and_login(client, email="owner@rbm.com")
    owner_headers = auth_headers(owner_token)
    member_token = register_and_login(client, email="colleague@rbm.com")
    member_headers = auth_headers(member_token)
    workspace_id = get_default_workspace_id(client, owner_headers)

    client.post(
        f"/api/v1/workspaces/{workspace_id}/members",
        json={"email": "colleague@rbm.com", "role": "admin"},
        headers=owner_headers,
    )

    response = client.delete(f"/api/v1/workspaces/{workspace_id}", headers=member_headers)
    assert response.status_code == 404


def test_owner_cannot_delete_only_workspace(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    workspace_id = get_default_workspace_id(client, headers)

    response = client.delete(f"/api/v1/workspaces/{workspace_id}", headers=headers)
    assert response.status_code == 400

    still_there = client.get("/api/v1/workspaces", headers=headers).json()
    assert any(w["id"] == workspace_id for w in still_there)


def test_owner_can_delete_a_second_workspace(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    extra = client.post("/api/v1/workspaces", json={"name": "Extra"}, headers=headers).json()

    response = client.delete(f"/api/v1/workspaces/{extra['id']}", headers=headers)
    assert response.status_code == 204

    remaining = client.get("/api/v1/workspaces", headers=headers).json()
    assert all(w["id"] != extra["id"] for w in remaining)


def test_owner_can_delete_workspace_full_of_data(client):
    token = register_and_login(client)
    headers = auth_headers(token)
    extra = client.post("/api/v1/workspaces", json={"name": "Cheia de dados"}, headers=headers).json()
    workspace_id = extra["id"]
    project = create_project(client, headers, workspace_id, name="Mudança")

    # A task inside the project (with a subtask, comment, checklist item and
    # resource assignment), plus a standalone task with no project at all.
    task = client.post(
        "/api/v1/tasks", json={"title": "Tarefa do projeto", "project_id": project["id"]}, headers=headers
    ).json()
    client.post(
        "/api/v1/tasks",
        json={"title": "Subtarefa", "project_id": project["id"], "parent_id": task["id"]},
        headers=headers,
    )
    client.post(f"/api/v1/tasks/{task['id']}/comments", json={"content": "Comentário"}, headers=headers)
    client.post(f"/api/v1/tasks/{task['id']}/checklist", json={"title": "Item"}, headers=headers)
    resource = client.post(
        f"/api/v1/workspaces/{workspace_id}/resources",
        json={"name": "Ana", "role": "Dev", "standard_rate": 100},
        headers=headers,
    ).json()
    client.post(
        f"/api/v1/tasks/{task['id']}/resources",
        json={"resource_id": resource["id"], "allocation_percent": 50},
        headers=headers,
    )
    client.post(
        "/api/v1/tasks", json={"title": "Tarefa avulsa (agenda)", "workspace_id": workspace_id}, headers=headers
    )

    # An automation rule (with a log entry) and a Gantt baseline tied to the
    # project - neither is reachable through Project.tasks' own cascade.
    rule = client.post(
        "/api/v1/automations",
        json={
            "name": "Regra", "trigger_event": "task_created", "conditions": {}, "actions": [],
            "project_id": project["id"],
        },
        headers=headers,
    ).json()
    client.post(
        "/api/v1/tasks", json={"title": "Dispara a regra", "project_id": project["id"], "priority": "P1"},
        headers=headers,
    )
    client.post(f"/api/v1/projects/{project['id']}/baselines", json={"name": "V1"}, headers=headers)

    # An OKR objective, scoped to the workspace directly (not through a project).
    now = datetime.now(timezone.utc)
    client.post(
        f"/api/v1/okr/objectives",
        params={"workspace_id": workspace_id},
        json={
            "title": "Objetivo", "start_date": (now - timedelta(days=1)).isoformat(),
            "end_date": (now + timedelta(days=30)).isoformat(),
        },
        headers=headers,
    )

    response = client.delete(f"/api/v1/workspaces/{workspace_id}", headers=headers)
    assert response.status_code == 204

    remaining = client.get("/api/v1/workspaces", headers=headers).json()
    assert all(w["id"] != workspace_id for w in remaining)
