"""Tests for Ed25519 Self-Hosted Licensing: issuance, tamper detection, heartbeat, revocation & 402 enforcement."""

from __future__ import annotations

import base64
import json

from app.config import get_settings
from app.licensing import verify_license_token
from tests.conftest import register_and_login


def test_issue_verify_tamper_revoke_and_renew_license(client):
    # Regular client MUST be blocked (403) from issuing vendor licenses
    client_token, _, _ = register_and_login(client, "normal_client@example.com", full_name="Normal Client")
    blocked_client = client.post(
        "/api/v1/licensing/issue",
        headers={"Authorization": f"Bearer {client_token}"},
        json={"customer_name": "Unauthorized", "customer_email": "x@y.es", "plan": "pro"},
    )
    assert blocked_client.status_code == 403

    # Platform SuperAdmin (configured in PLATFORM_ADMIN_EMAILS, default admin@urraka.app) issues license
    token, _, _ = register_and_login(client, "admin@urraka.app", full_name="Urraka SuperAdmin")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Vendor issues an Ed25519 signed license for an Enterprise Self-Hosted client
    issue = client.post(
        "/api/v1/licensing/issue",
        headers=headers,
        json={
            "customer_name": "Banco Seguro SA",
            "customer_email": "ciso@bancoseguro.es",
            "plan": "enterprise",
            "duration_days": 365,
            "max_users": 100,
            "max_audits": 200,
        },
    )
    assert issue.status_code == 201, issue.text
    lic = issue.json()
    lic_token = lic["license_token"]
    assert lic_token.startswith("URK1.")

    # 2. Local Ed25519 verification succeeds
    ver = verify_license_token(lic_token)
    assert ver.valid is True
    assert ver.state == "active"

    # 3. Tamper detection: modifying payload (e.g. extending expires_at) MUST fail Ed25519 signature!
    prefix, payload_b64, sig_b64 = lic_token.split(".")
    pad = "=" * (-len(payload_b64) % 4)
    claims = json.loads(base64.urlsafe_b64decode(payload_b64 + pad))
    claims["max_users"] = 999999
    tampered_payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    tampered_token = f"{prefix}.{tampered_payload}.{sig_b64}"
    tampered_check = verify_license_token(tampered_token)
    assert tampered_check.valid is False
    assert tampered_check.state == "invalid"

    # 4. Self-Hosted client calls public Heartbeat /verify -> active=True and records heartbeat IP
    hb = client.post(
        "/api/v1/licensing/verify",
        json={"license_token": lic_token, "instance_version": "2.0.0"},
    )
    assert hb.status_code == 200
    assert hb.json()["active"] is True

    # 5. Vendor revokes the subscription -> next heartbeat returns active=False (revoked)!
    rev = client.post(f"/api/v1/licensing/{lic['id']}/revoke", headers=headers)
    assert rev.status_code == 200
    assert rev.json()["status"] == "revoked"

    hb_rev = client.post(
        "/api/v1/licensing/verify",
        json={"license_token": lic_token, "instance_version": "2.0.0"},
    )
    assert hb_rev.status_code == 200
    assert hb_rev.json()["active"] is False
    assert hb_rev.json()["status"] == "revoked"

    # 6. Vendor renews subscription -> new signed token becomes active again
    ren = client.post(f"/api/v1/licensing/{lic['id']}/renew", headers=headers, json={"extra_days": 365})
    assert ren.status_code == 200
    new_token = ren.json()["license_token"]
    hb_ok = client.post("/api/v1/licensing/verify", json={"license_token": new_token})
    assert hb_ok.json()["active"] is True


def test_self_hosted_mode_enforces_402_without_valid_license(client, monkeypatch):
    # Vendor SuperAdmin issues license, then a regular client activates it on their Self-Hosted server
    vendor_token, _, _ = register_and_login(client, "admin@urraka.app", full_name="Urraka SuperAdmin")
    token, _, _ = register_and_login(client, "selfhost_admin@example.com", full_name="Client Admin")
    headers = {"Authorization": f"Bearer {token}"}

    # Issue a valid license while in vendor mode
    lic_token = client.post(
        "/api/v1/licensing/issue",
        headers={"Authorization": f"Bearer {vendor_token}"},
        json={
            "customer_name": "Cliente OnPrem SL",
            "customer_email": "it@onprem.es",
            "plan": "pro",
            "duration_days": 90,
        },
    ).json()["license_token"]

    # Switch instance into self_hosted mode with NO license activated yet
    settings = get_settings()
    monkeypatch.setattr(settings, "deployment_mode", "self_hosted")
    monkeypatch.setattr(settings, "license_key", "")

    # Creating an audit MUST be blocked with HTTP 402 Payment Required
    blocked = client.post(
        "/api/v1/audits",
        headers=headers,
        json={"framework_code": "ENS", "name": "Blocked Audit", "organization": "OnPrem"},
    )
    assert blocked.status_code == 402

    # Client admin activates their signed Ed25519 license -> creating audits works immediately!
    act = client.post(
        "/api/v1/licensing/activate",
        headers=headers,
        json={"license_token": lic_token},
    )
    assert act.status_code == 200, act.text
    assert act.json()["activated"] is True

    allowed = client.post(
        "/api/v1/audits",
        headers=headers,
        json={"framework_code": "ENS", "name": "Licensed Audit", "organization": "OnPrem"},
    )
    assert allowed.status_code == 201
