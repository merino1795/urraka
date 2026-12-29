"""Tests for Zero-Leakage Sovereign Storage (BYOS/Local Agent/Browser) & RGPD ARCO-POL rights."""

from __future__ import annotations

import hashlib

from tests.conftest import register_and_login


def test_sovereign_storage_config_external_evidence_and_edge_scan(client):
    token, _, _ = register_and_login(client, "sovereign_owner@example.com", full_name="Owner Soberano")
    headers = {"Authorization": f"Bearer {token}"}

    # Switch tenant storage to local_agent (PC/server of the organization)
    cfg_resp = client.put(
        "/api/v1/storage-config",
        headers=headers,
        json={
            "mode": "local_agent",
            "local_agent_url": "http://192.168.1.90:8787",
            "local_agent_token": "AgentSecretToken#2026",
            "prompt_on_login": False,
        },
    )
    assert cfg_resp.status_code == 200, cfg_resp.text
    cfg = cfg_resp.json()
    assert cfg["mode"] == "local_agent"
    assert cfg["prompt_on_login"] is True  # always enforced for dynamic IP!
    assert cfg["has_local_agent_token"] is True
    assert "AgentSecretToken" not in str(cfg)

    # Create audit and register Zero-Leakage external evidence (0 raw bytes uploaded to cloud!)
    audit = client.post(
        "/api/v1/audits",
        headers=headers,
        json={"framework_code": "NIS2", "name": "Auditoría NIS2 Zero-Leakage", "organization": "InfraCritica SA"},
    ).json()
    ctrl_id = audit["controls"][0]["id"]
    fake_sha = hashlib.sha256(b"confidential-local-rack-photo").hexdigest()

    ext = client.post(
        f"/api/v1/evidences/controls/{ctrl_id}/external",
        headers=headers,
        json={
            "storage_backend": "local_agent",
            "external_ref": "lv_abc123456",
            "original_filename": "diagrama_red_clasificado.pdf",
            "mime_type": "application/pdf",
            "file_kind": "document",
            "size_bytes": 425000,
            "sha256_hash": fake_sha,
            "title": "Diagrama Red Clasificado (solo en servidor propio)",
            "notes": "No sale de la intranet",
            "source": "web",
        },
    )
    assert ext.status_code == 201, ext.text
    ev = ext.json()
    assert ev["storage_backend"] == "local_agent"
    assert ev["external_ref"] == "lv_abc123456"

    # Trying to download binary from SaaS cloud returns 409 (proving 0 bytes are on SaaS cloud!)
    dl = client.get(f"/api/v1/evidences/{ev['id']}/download", headers=headers)
    assert dl.status_code == 409

    # Register PII-redacted edge massive analysis (scanned 100% on client's PC)
    edge = client.post(
        f"/api/v1/analyzer/audits/{audit['id']}/register-edge",
        headers=headers,
        json={
            "original_filename": "iphone_55k_edge_scan.pdf",
            "file_format": "pdf",
            "size_bytes": 185000000,
            "sha256_hash": hashlib.sha256(b"55k-edge-pdf").hexdigest(),
            "units_scanned": 55420,
            "unit_label": "páginas",
            "relevant_hits_count": 12,
            "pii_redacted_count": 48,
            "processing_ms": 4200,
            "extracted_findings": [
                {
                    "category": "Seguridad Móvil / iOS / MDM",
                    "severity": "critical",
                    "location": "Página 29110",
                    "snippet": "backup unencrypted detected for [EMAIL_REDACTED]",
                    "matched_control_codes": ["NIS2-21h"],
                }
            ],
            "user_focus": "Cifrado móvil NIS2",
        },
    )
    assert edge.status_code == 201, edge.text
    assert "edge-sovereign" in edge.json()["provider_used"]
    assert edge.json()["units_scanned"] == 55420


def test_rgpd_arco_pol_rights_dpo_export_and_erasure(client):
    owner_tok, _, _ = register_and_login(client, "rgpd_owner@example.com", full_name="Owner RGPD")
    owner_headers = {"Authorization": f"Bearer {owner_tok}"}

    # Owner adds a DPO (Delegado de Protección de Datos)
    dpo_resp = client.post(
        "/api/v1/tenant/members",
        headers=owner_headers,
        json={
            "email": "dpo_officer@example.com",
            "full_name": "Laura DPO",
            "role": "dpo",
            "password": "DpoPassword#2026!",
        },
    )
    assert dpo_resp.status_code == 201
    dpo_tok = client.post(
        "/api/v1/auth/login",
        json={"email": "dpo_officer@example.com", "password": "DpoPassword#2026!"},
    ).json()["access_token"]
    dpo_headers = {"Authorization": f"Bearer {dpo_tok}"}

    # DPO updates workspace retention policy (Art. 5.1.e RGPD)
    ret = client.patch("/api/v1/privacy/retention", headers=dpo_headers, json={"retention_days": 180})
    assert ret.status_code == 200
    assert ret.json()["retention_days"] == 180

    # User exercises Art. 7 (Consent), Art. 16 (Rectification) and Art. 15/20 (Portable Export)
    consent = client.post(
        "/api/v1/privacy/consent",
        headers=dpo_headers,
        json={"purpose": "local_sovereignty", "granted": True, "policy_version": "v2.0-2026"},
    )
    assert consent.status_code == 201

    rect = client.patch(
        "/api/v1/privacy/profile",
        headers=dpo_headers,
        json={"full_name": "Laura Martínez DPO", "organization": "Privacidad SL"},
    )
    assert rect.status_code == 200
    assert rect.json()["full_name"] == "Laura Martínez DPO"

    export = client.get("/api/v1/privacy/export-my-data", headers=dpo_headers)
    assert export.status_code == 200
    exp_json = export.json()
    assert exp_json["personal_profile"]["email"] == "dpo_officer@example.com"
    assert len(exp_json["consents"]) >= 1

    # User exercises Art. 17 (Right to Erasure / Derecho al Olvido)
    erased = client.delete("/api/v1/privacy/delete-my-account", headers=dpo_headers)
    assert erased.status_code == 200
    assert erased.json()["erased"] is True

    # Deleted user can no longer authenticate, and audit logs are anonymized (no raw email!)
    me_after = client.get("/api/v1/auth/me", headers=dpo_headers)
    assert me_after.status_code == 401

    logs = client.get("/api/v1/audit-logs", headers=owner_headers).json()
    assert any(l["user_email"].startswith("anon_") and l["user_email"].endswith("@redacted.local") for l in logs)
