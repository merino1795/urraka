"""AI drafting, massive 60,000-line streaming forensic analysis & PDF/DOCX/MD report tests."""

from __future__ import annotations

import io

from PIL import Image

from tests.conftest import register_and_login


def _sample_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (200, 120), color=(16, 185, 129)).save(buf, format="PNG")
    return buf.getvalue()


def test_massive_60000_line_iphone_audit_analysis_and_reports(client):
    token, _, _ = register_and_login(client, "forensic_ai@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Create ENS audit
    audit = client.post(
        "/api/v1/audits",
        headers=headers,
        json={
            "framework_code": "ENS",
            "name": "Auditoría ENS + Movilidad Corporativa",
            "organization": "Ayuntamiento Demo",
            "scope": "Infraestructura TI y flota iPhone corporativa",
        },
    ).json()
    audit_id = audit["id"]
    first_ctrl_id = audit["controls"][0]["id"]

    # Attach an image evidence to verify embedded images in PDF & DOCX
    up = client.post(
        f"/api/v1/evidences/controls/{first_ctrl_id}",
        headers=headers,
        files={"file": ("evidencia_politica.png", _sample_png(), "image/png")},
        data={"title": "Captura Política Firmada", "notes": "Firmada por Dirección", "source": "web"},
    )
    assert up.status_code == 201

    # Draft control with AI assistant
    ai_ctrl = client.post(
        "/api/v1/reports/ai/draft-control",
        headers=headers,
        json={"control_id": first_ctrl_id, "extra_context": "Política aprobada y verificada en intranet"},
    )
    assert ai_ctrl.status_code == 200
    draft_data = ai_ctrl.json()
    assert draft_data["findings"]
    assert draft_data["recommendations"]

    # Update control with drafted text
    upd = client.patch(
        f"/api/v1/audits/controls/{first_ctrl_id}",
        headers=headers,
        json={
            "status": draft_data["suggested_status"],
            "maturity_level": draft_data["suggested_maturity"],
            "findings": draft_data["findings"],
            "recommendations": draft_data["recommendations"],
        },
    )
    assert upd.status_code == 200

    # Simulate a MASSIVE 60,000-line iPhone forensic/audit export with noise + critical buried signals + PII
    noise = "2026-12-20 10:00:01 INFO com.apple.springboard heartbeat status=ok battery=92%\n"
    signals = (
        "Page 12400: WARNING iPhone corporate device backup unencrypted detected for user juan.perez@empresa.es DNI 12345678Z\n"
        "Page 28110: CRITICAL CVE-2025-24201 WebKit outdated iOS firmware and jailbreak indicator Cydia found\n"
        "Page 41990: HIGH MFA disabled on MDM enrollment portal password=SuperSecret123! TLS 1.0 negotiated\n"
        "Page 55210: HIGH WhatsApp database and contacts export found in plaintext without encryption\n"
    )
    massive_dump = (noise * 30000 + signals + noise * 30000).encode("utf-8")

    an_resp = client.post(
        f"/api/v1/analyzer/audits/{audit_id}/analyze",
        headers=headers,
        files={"file": ("iphone_forensic_55k_pages.log", massive_dump, "text/plain")},
        data={"user_focus": "Detectar riesgos de cifrado, jailbreak, CVE y RGPD en iPhone corporativo"},
    )
    assert an_resp.status_code == 201, an_resp.text
    an = an_resp.json()
    assert an["units_scanned"] >= 60000
    assert an["relevant_hits_count"] >= 4
    assert an["pii_redacted_count"] >= 3  # email, DNI, password MUST be redacted!
    assert "juan.perez@empresa.es" not in an["ai_summary"]
    assert all("SuperSecret123!" not in f["snippet"] for f in an["extracted_findings"])
    assert len(an["mapped_controls"]) >= 1

    # Apply extracted findings directly to audit controls
    apply_resp = client.post(f"/api/v1/analyzer/{an['id']}/apply", headers=headers)
    assert apply_resp.status_code == 200
    assert apply_resp.json()["updated_controls"] >= 1

    # AI Executive Summary
    sum_resp = client.post(f"/api/v1/reports/ai/draft-summary/{audit_id}", headers=headers)
    assert sum_resp.status_code == 200
    assert len(sum_resp.json()["executive_summary"]) > 80

    # Export PDF, DOCX, and Markdown (all must succeed and include massive analysis section)
    pdf_resp = client.get(f"/api/v1/reports/audits/{audit_id}/pdf", headers=headers)
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF-")
    assert len(pdf_resp.content) > 2000

    docx_resp = client.get(f"/api/v1/reports/audits/{audit_id}/docx", headers=headers)
    assert docx_resp.status_code == 200
    assert docx_resp.content.startswith(b"PK\x03\x04")
    assert len(docx_resp.content) > 4000

    md_resp = client.get(f"/api/v1/reports/audits/{audit_id}/markdown", headers=headers)
    assert md_resp.status_code == 200
    md_text = md_resp.content.decode("utf-8")
    assert "iphone_forensic_55k_pages.log" in md_text
    assert "SHA-256" in md_text


def test_byoai_local_and_online_config_encryption_and_ssrf(client):
    token, _, _ = register_and_login(client, "byoai_user@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Configure Local Ollama AI -> must force prompt_on_login=True and return local warning
    save_local = client.put(
        "/api/v1/ai-config",
        headers=headers,
        json={
            "mode": "local",
            "provider": "ollama",
            "endpoint_url": "http://192.168.1.50:11434",
            "model_name": "llama3.1",
            "prompt_on_login": False,
        },
    )
    assert save_local.status_code == 200, save_local.text
    cfg = save_local.json()
    assert cfg["mode"] == "local"
    assert cfg["prompt_on_login"] is True  # always enforced for local dynamic IP!
    assert "IP dinámica" in cfg["local_warning"]

    # SSRF attempt against AWS/cloud metadata IP must be blocked (400)
    ssrf = client.put(
        "/api/v1/ai-config",
        headers=headers,
        json={
            "mode": "local",
            "provider": "ollama",
            "endpoint_url": "http://169.254.169.254/latest/meta-data",
            "model_name": "llama3.1",
        },
    )
    assert ssrf.status_code == 400

    # Configure Online Gemini AI with API key -> stored encrypted, returned masked only
    save_online = client.put(
        "/api/v1/ai-config",
        headers=headers,
        json={
            "mode": "online",
            "provider": "gemini",
            "model_name": "gemini-2.5-flash",
            "api_key": "AIzaSyExampleSecretKey1234567890",
            "prompt_on_login": True,
        },
    )
    assert save_online.status_code == 200
    online_cfg = save_online.json()
    assert online_cfg["has_api_key"] is True
    assert online_cfg["api_key_hint"] == "AIza...7890"
    assert "ExampleSecretKey" not in str(online_cfg)
