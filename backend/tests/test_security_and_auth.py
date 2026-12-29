"""Security controls, authentication, rate limiting, Multi-Tenant SaaS isolation & RBAC tests."""

from __future__ import annotations

from tests.conftest import register_and_login


def test_health_and_security_headers(client):
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json()["status"] == "ok"
    assert resp.headers.get("x-content-type-options") == "nosniff"
    assert resp.headers.get("x-frame-options") == "DENY"
    assert "content-security-policy" in {k.lower() for k in resp.headers.keys()}


def test_weak_password_rejected(client):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": "weak@example.com",
            "full_name": "Weak User",
            "organization": "Test",
            "password": "password123",
        },
    )
    assert resp.status_code == 422


def test_auth_flow_and_refresh(client):
    access, refresh, user = register_and_login(client, "owner_sec@example.com", full_name="Owner Sec")
    assert user["role"] == "owner"
    assert user["tenant_id"]

    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access}"})
    assert me.status_code == 200
    assert me.json()["email"] == "owner_sec@example.com"

    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh})
    assert ref.status_code == 200
    assert ref.json()["access_token"]


def test_login_rate_limiting_blocks_bruteforce(client):
    register_and_login(client, "target_bf@example.com")
    statuses = []
    for _ in range(11):
        r = client.post(
            "/api/v1/auth/login",
            json={"email": "target_bf@example.com", "password": "WrongPassword#999"},
        )
        statuses.append(r.status_code)
    assert 429 in statuses


def test_multi_tenant_isolation_and_team_rbac(client):
    # Two separate SaaS organizations (tenants)
    token_a, _, user_a = register_and_login(client, "tenant_a@example.com", full_name="Owner A")
    token_b, _, user_b = register_and_login(client, "tenant_b@example.com", full_name="Owner B")
    assert user_a["tenant_id"] != user_b["tenant_id"]

    create_resp = client.post(
        "/api/v1/audits",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "framework_code": "ENS",
            "name": "Auditoría Confidencial Tenant A",
            "organization": "Empresa A",
            "scope": "CPD Principal",
        },
    )
    assert create_resp.status_code == 201
    audit_id = create_resp.json()["id"]

    # Tenant B MUST receive 403 Forbidden (zero cross-tenant IDOR!)
    forbidden = client.get(
        f"/api/v1/audits/{audit_id}",
        headers={"Authorization": f"Bearer {token_b}"},
    )
    assert forbidden.status_code == 403

    # Owner A invites a viewer member into Tenant A
    add_viewer = client.post(
        "/api/v1/tenant/members",
        headers={"Authorization": f"Bearer {token_a}"},
        json={
            "email": "viewer_a@example.com",
            "full_name": "Viewer A",
            "role": "viewer",
            "password": "ViewerPass#2026!",
        },
    )
    assert add_viewer.status_code == 201

    login_viewer = client.post(
        "/api/v1/auth/login",
        json={"email": "viewer_a@example.com", "password": "ViewerPass#2026!"},
    ).json()
    viewer_token = login_viewer["access_token"]

    # Same-tenant viewer CAN read Tenant A's audit...
    can_read = client.get(
        f"/api/v1/audits/{audit_id}",
        headers={"Authorization": f"Bearer {viewer_token}"},
    )
    assert can_read.status_code == 200

    # ...but CANNOT modify or create audits (RBAC enforcement!)
    cannot_create = client.post(
        "/api/v1/audits",
        headers={"Authorization": f"Bearer {viewer_token}"},
        json={"framework_code": "ENS", "name": "Intento Viewer", "organization": "Empresa A"},
    )
    assert cannot_create.status_code == 403

    # Owner A upgrades SaaS plan to PRO and checks updated quotas
    upgrade = client.patch(
        "/api/v1/tenant/plan",
        headers={"Authorization": f"Bearer {token_a}"},
        json={"plan": "pro"},
    )
    assert upgrade.status_code == 200
    assert upgrade.json()["plan"] == "pro"
    assert upgrade.json()["max_audits"] == 30
