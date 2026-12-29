"""Tests for Anti-Phishing Email Shield (.eml, manual, IMAP anti-SSRF) & Defensive Tech Audit."""

from __future__ import annotations

from tests.conftest import register_and_login


def test_email_shield_detects_phishing_and_parses_eml(client):
    token, _, _ = register_and_login(client, "shield_user@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Phishing manual email analysis
    phish = client.post(
        "/api/v1/email-shield/analyze",
        headers=headers,
        json={
            "subject": "URGENTE: Cuenta suspendida en 24 horas",
            "sender": "Banco Santander <alertas@soporte-externo.xyz>",
            "reply_to": "cobros@dominio-raro.top",
            "headers_text": "Authentication-Results: mx.corp; spf=fail; dkim=none; dmarc=fail",
            "body_text": "Verifica tu identidad inmediatamente en http://185.220.101.9/login",
            "attachments": ["factura.pdf.exe"],
        },
    )
    assert phish.status_code == 201, phish.text
    p_data = phish.json()
    assert p_data["verdict"] == "phishing"
    assert p_data["risk_score"] >= 70
    assert p_data["auth_status"]["spf"] == "fail"
    assert p_data["auth_status"]["dmarc"] == "fail"
    assert len(p_data["indicators"]) >= 4

    # 2. Safe email analysis
    safe = client.post(
        "/api/v1/email-shield/analyze",
        headers=headers,
        json={
            "subject": "Acta reunión semanal del equipo",
            "sender": "Compañero <compi@empresa.es>",
            "headers_text": "Authentication-Results: mx.empresa.es; spf=pass; dkim=pass; dmarc=pass",
            "body_text": "Hola equipo, os comparto el resumen de la reunión de hoy.",
        },
    )
    assert safe.status_code == 201
    assert safe.json()["verdict"] == "safe"

    # 3. Upload raw .eml file
    raw_eml = (
        b"From: Microsoft Security <alert@fake-domain.xyz>\r\n"
        b"Reply-To: hacker@another.top\r\n"
        b"Subject: Urgent action required - account suspended\r\n"
        b"Authentication-Results: mx.test; spf=fail; dmarc=fail\r\n"
        b"Content-Type: text/plain; charset=utf-8\r\n\r\n"
        b"Verify your account immediately at http://bit.ly/fake123\r\n"
    )
    eml_resp = client.post(
        "/api/v1/email-shield/analyze-eml",
        headers=headers,
        files={"file": ("suspicious.eml", raw_eml, "message/rfc822")},
    )
    assert eml_resp.status_code == 201
    assert eml_resp.json()["verdict"] == "phishing"

    # 4. IMAP anti-SSRF blocks cloud metadata host
    ssrf = client.post(
        "/api/v1/email-shield/imap/scan",
        headers=headers,
        json={
            "imap_host": "169.254.169.254",
            "imap_port": 993,
            "username": "test@example.com",
            "password": "dummy",
        },
    )
    assert ssrf.status_code == 400


def test_defensive_tech_audit_ports_cves_and_patch_checks(client):
    token, _, _ = register_and_login(client, "tech_auditor@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    inv = (
        "22/tcp open ssh OpenSSH 8.9p1 Ubuntu\n"
        "23/tcp open telnet Linux telnetd\n"
        "80/tcp open http Apache httpd 2.4.49\n"
        "3306/tcp open mysql MySQL 5.7.38\n"
    )
    resp = client.post(
        "/api/v1/tech-audit/analyze-services",
        headers=headers,
        json={"asset_name": "Servidor Producción 01", "inventory_text": inv},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["services_parsed"] == 4
    assert data["critical_count"] >= 2  # Telnet 23 + Apache 2.4.49
    assert any("CVE-2021-41773" in f["cves"] for f in data["findings"])
    assert all(f["patch_verification"] for f in data["findings"])
