"""Tests for Zero-Access Platform SuperAdmin vs Client separation & Payment Gateway (Stripe/Sandbox)."""

from __future__ import annotations

import hashlib
import hmac
import json

from app.config import get_settings
from tests.conftest import register_and_login


def test_client_cannot_access_platform_superadmin_and_superadmin_sees_only_metrics(client):
    # 1. Register a regular client and create a confidential audit with sensitive title
    c_token, _, c_user = register_and_login(
        client, "ceo@clinicanorte-demo.es", full_name="Cliente Real"
    )
    assert c_user["is_platform_admin"] is False
    c_headers = {"Authorization": f"Bearer {c_token}"}

    created = client.post(
        "/api/v1/audits",
        headers=c_headers,
        json={
            "framework_codes": ["ENS", "RGPD"],
            "name": "AUDITORIA_SECRETA_PACIENTES_2026",
            "organization": "Clinica Norte SL",
            "scope": "Historiales medicos confidenciales",
        },
    )
    assert created.status_code == 201

    # Client MUST get 403 on Platform SuperAdmin console
    forbidden = client.get("/api/v1/platform-admin/overview", headers=c_headers)
    assert forbidden.status_code == 403

    # 2. Register Platform SuperAdmin (default PLATFORM_ADMIN_EMAILS = admin@urraka.app)
    a_token, _, a_user = register_and_login(
        client, "admin@urraka.app", full_name="Operador Urraka"
    )
    assert a_user["is_platform_admin"] is True
    a_headers = {"Authorization": f"Bearer {a_token}"}

    overview = client.get("/api/v1/platform-admin/overview", headers=a_headers)
    assert overview.status_code == 200, overview.text
    body_text = overview.text
    data = overview.json()

    # ZERO-ACCESS PRIVACY WALL: sensitive audit title/content MUST NEVER appear in SuperAdmin response!
    assert "AUDITORIA_SECRETA_PACIENTES_2026" not in body_text
    assert "Historiales medicos confidenciales" not in body_text

    # SuperAdmin DOES see client's subscription & numeric resource consumption
    clinica = next(t for t in data["tenants"] if t["tenant_id"] == c_user["tenant_id"])
    assert clinica["plan"] == "free"
    assert clinica["subscription_status"] == "active"
    assert clinica["resources"]["audits_used"] == 1

    # SuperAdmin cannot directly read the client's audit by ID either (strict multi-tenant isolation)
    audit_id = created.json()["id"]
    idor = client.get(f"/api/v1/audits/{audit_id}", headers=a_headers)
    assert idor.status_code == 403


def test_sandbox_payment_gateway_and_stripe_webhook(client, monkeypatch):
    c_token, _, _ = register_and_login(
        client, "pagos@empresa-demo.es", full_name="Responsable Pagos"
    )
    headers = {"Authorization": f"Bearer {c_token}"}

    # 1. Billing overview defaults to transparent Sandbox mode when STRIPE_SECRET_KEY is empty
    ov = client.get("/api/v1/billing/plans", headers=headers)
    assert ov.status_code == 200
    assert ov.json()["gateway_mode"] == "sandbox"
    assert ov.json()["current_plan"] == "free"

    # 2. Start Sandbox checkout for Pro plan
    start = client.post("/api/v1/billing/checkout", headers=headers, json={"plan": "pro"})
    assert start.status_code == 200
    sess = start.json()
    assert sess["mode"] == "sandbox"
    assert sess["amount_eur"] == 49

    # 3. Confirm Sandbox payment -> upgrades plan, creates invoice, updates quotas
    conf = client.post(
        "/api/v1/billing/sandbox/confirm",
        headers=headers,
        json={"plan": "pro", "session_id": sess["session_id"]},
    )
    assert conf.status_code == 200
    assert conf.json()["activated"] is True
    assert conf.json()["invoice_number"].startswith("URK-")
    assert conf.json()["tenant"]["plan"] == "pro"
    assert conf.json()["tenant"]["max_audits"] == 30

    # 4. Signed Stripe webhook test (verifies HMAC-SHA256 Stripe-Signature & upgrades to enterprise)
    settings = get_settings()
    monkeypatch.setattr(settings, "stripe_webhook_secret", "whsec_test_secret_123")
    tenant_id = conf.json()["tenant"]["id"]
    event_payload = json.dumps(
        {
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": "cs_live_test_999",
                    "customer": "cus_test_1",
                    "subscription": "sub_test_1",
                    "client_reference_id": tenant_id,
                    "metadata": {"tenant_id": tenant_id, "plan": "enterprise"},
                }
            },
        }
    ).encode("utf-8")
    ts = "1735480000"
    sig = hmac.new(b"whsec_test_secret_123", f"{ts}.".encode() + event_payload, hashlib.sha256).hexdigest()

    wh = client.post(
        "/api/v1/billing/webhook/stripe",
        content=event_payload,
        headers={"Stripe-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"},
    )
    assert wh.status_code == 200, wh.text

    # Verify tenant upgraded to Enterprise via Stripe webhook
    t_after = client.get("/api/v1/tenant", headers=headers).json()
    assert t_after["plan"] == "enterprise"
    assert t_after["billing_provider"] == "stripe"
    assert t_after["max_audits"] == 500
