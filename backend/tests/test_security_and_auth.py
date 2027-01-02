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


def test_audit_remediations_security_controls(client):
    import pytest
    from starlette.requests import Request
    from app.ai_assistant import test_ai_connection
    from app.config import DEFAULT_DEV_SECRET, Settings
    from app.crypto_utils import _fernet_v1, _legacy_fernet, decrypt_secret, encrypt_secret
    from app.security import get_client_ip

    # C1: SSRF blocking for cloud metadata & private online endpoints
    ssrf_meta = test_ai_connection(
        mode="local",
        provider="ollama",
        endpoint_url="http://169.254.169.254/latest/meta-data/",
        model_name="llama3",
        api_key="",
    )
    assert ssrf_meta["reachable"] is False
    assert "no válida" in ssrf_meta["message"].lower()

    ssrf_online_private = test_ai_connection(
        mode="online",
        provider="openai_compatible",
        endpoint_url="https://10.0.0.5:8443/v1",
        model_name="gpt",
        api_key="sk-test",
    )
    assert ssrf_online_private["reachable"] is False

    # C2 & M3: Block DEFAULT_DEV_SECRET and CORS '*' in production / self_hosted
    with pytest.raises(ValueError):
        Settings(app_env="production", secret_key=DEFAULT_DEV_SECRET)
    with pytest.raises(ValueError):
        Settings(app_env="development", deployment_mode="self_hosted", secret_key=DEFAULT_DEV_SECRET)
    with pytest.raises(ValueError):
        Settings(
            app_env="production",
            secret_key="a" * 40,
            cors_origins="*",
        )

    # M4: HKDF Fernet encryption + backwards-compatible v1 & legacy decryption
    ct_v2 = encrypt_secret("my-secret-totp-key")
    assert decrypt_secret(ct_v2) == "my-secret-totp-key"
    ct_v1 = _fernet_v1().encrypt(b"v1-secret").decode("ascii")
    assert decrypt_secret(ct_v1) == "v1-secret"
    ct_legacy = _legacy_fernet().encrypt(b"legacy-secret").decode("ascii")
    assert decrypt_secret(ct_legacy) == "legacy-secret"

    # H2: Untrusted peer cannot spoof X-Forwarded-For; malformed XFF ignored
    scope_untrusted = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(b"x-forwarded-for", b"1.2.3.4")],
        "client": ("198.51.100.77", 12345),
    }
    assert get_client_ip(Request(scope_untrusted)) == "198.51.100.77"

    scope_trusted_spoofed = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(b"x-forwarded-for", b"attacker.com, 203.0.113.5")],
        "client": ("127.0.0.1", 12345),
    }
    assert get_client_ip(Request(scope_trusted_spoofed)) == "203.0.113.5"

    # M2: Password policy rejects <12 chars and low-entropy repeated characters
    for bad_pwd in ("Aa1!short9", "Aa1!aaaaaaaaaaaa", "Password123!"):
        r_bad = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"pwd_{abs(hash(bad_pwd))}@example.com",
                "full_name": "Pwd Test",
                "organization": "Test",
                "password": bad_pwd,
            },
        )
        assert r_bad.status_code == 422

    # C3 & H5: HttpOnly refresh cookie, refresh rotation & server-side logout JTI revocation
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "cookie_rot@example.com",
            "full_name": "Cookie Rotation",
            "organization": "SecCookie SL",
            "password": "CookieStrong#2026!",
        },
    )
    assert reg.status_code == 201
    set_cookie = reg.headers.get("set-cookie", "")
    assert "urraka_refresh_token=" in set_cookie
    assert "httponly" in set_cookie.lower()
    assert "samesite=strict" in set_cookie.lower()
    access1 = reg.json()["access_token"]
    refresh1 = reg.json()["refresh_token"]

    # Refresh rotates refresh1 -> old refresh1 is revoked!
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh1})
    assert ref.status_code == 200
    reused_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": refresh1})
    assert reused_ref.status_code == 401

    # Logout revokes active access token immediately
    lo = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {access1}"})
    assert lo.status_code == 200
    me_after_logout = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access1}"})
    assert me_after_logout.status_code == 401

    # H3: External evidence rejects spoofed MIME / HTML / dangerous external_ref
    tok, _, _ = register_and_login(client, "ext_ev_sec@example.com")
    audit = client.post(
        "/api/v1/audits",
        headers={"Authorization": f"Bearer {tok}"},
        json={"framework_code": "ENS", "name": "Ext Ev Sec", "organization": "SecLab"},
    ).json()
    ctrl_id = audit["controls"][0]["id"]
    bad_ext = client.post(
        f"/api/v1/evidences/controls/{ctrl_id}/external",
        headers={"Authorization": f"Bearer {tok}"},
        json={
            "storage_backend": "local_agent",
            "external_ref": "javascript:alert(1)",
            "original_filename": "evil.html",
            "mime_type": "text/html",
            "file_kind": "document",
            "size_bytes": 100,
            "sha256_hash": "a" * 64,
        },
    )
    assert bad_ext.status_code == 400
