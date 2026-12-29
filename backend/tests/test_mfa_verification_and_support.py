"""Tests for Email Verification, RFC 6238 2FA/MFA (TOTP + QR + Recovery Codes) & Support Tickets."""

from __future__ import annotations

from app.mfa_totp import current_totp_code


def test_email_verification_and_2fa_totp_full_lifecycle(client):
    # 1. Register new account -> unverified email + demo code returned when SMTP not set
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "mfa_tester@example.com",
            "full_name": "Tester 2FA",
            "organization": "SecureAuth SL",
            "password": "StrongPassword#2026!",
        },
    )
    assert reg.status_code == 201, reg.text
    reg_data = reg.json()
    assert reg_data["user"]["email_verified"] is False
    assert reg_data["user"]["mfa_enabled"] is False
    code = reg_data["demo_verification_code"]
    assert len(code) == 6
    headers = {"Authorization": f"Bearer {reg_data['access_token']}"}

    # Wrong verification code fails
    bad_v = client.post("/api/v1/auth/verify-email", headers=headers, json={"code": "000000"})
    if code != "000000":
        assert bad_v.status_code == 400

    # Correct code verifies email
    ok_v = client.post("/api/v1/auth/verify-email", headers=headers, json={"code": code})
    assert ok_v.status_code == 200
    assert ok_v.json()["email_verified"] is True

    # 2. Setup 2FA TOTP -> generates secret + otpauth URI + SVG QR
    setup = client.post("/api/v1/auth/mfa/setup", headers=headers)
    assert setup.status_code == 200, setup.text
    setup_data = setup.json()
    secret = setup_data["secret"]
    assert setup_data["otpauth_uri"].startswith("otpauth://totp/")
    assert setup_data["qr_svg_data_uri"].startswith("data:image/svg+xml;base64,")

    # 3. Enable 2FA with valid TOTP code -> returns 6 single-use recovery codes
    live_totp = current_totp_code(secret)
    en = client.post("/api/v1/auth/mfa/enable", headers=headers, json={"code": live_totp})
    assert en.status_code == 200, en.text
    recovery_codes = en.json()["recovery_codes"]
    assert len(recovery_codes) == 6

    # 4. Login now requires 2FA challenge (NO access token issued on step 1!)
    step1 = client.post(
        "/api/v1/auth/login",
        json={"email": "mfa_tester@example.com", "password": "StrongPassword#2026!"},
    )
    assert step1.status_code == 200
    s1 = step1.json()
    assert s1["mfa_required"] is True
    assert s1["access_token"] == ""
    challenge = s1["mfa_challenge_token"]

    # Wrong 2FA code rejected
    bad_mfa = client.post(
        "/api/v1/auth/login/mfa",
        json={"mfa_challenge_token": challenge, "code": "999999"},
    )
    if live_totp != "999999":
        assert bad_mfa.status_code == 401

    # Valid TOTP completes login
    step2 = client.post(
        "/api/v1/auth/login/mfa",
        json={"mfa_challenge_token": challenge, "code": current_totp_code(secret)},
    )
    assert step2.status_code == 200
    assert step2.json()["access_token"]

    # Single-use recovery code works ONCE and cannot be reused
    rec_code = recovery_codes[0]
    step2_rec = client.post(
        "/api/v1/auth/login/mfa",
        json={"mfa_challenge_token": challenge, "code": rec_code},
    )
    assert step2_rec.status_code == 200
    reused = client.post(
        "/api/v1/auth/login/mfa",
        json={"mfa_challenge_token": challenge, "code": rec_code},
    )
    assert reused.status_code == 401

    # 5. Disable 2FA cleanly
    dis = client.post(
        "/api/v1/auth/mfa/disable",
        headers=headers,
        json={"password": "StrongPassword#2026!", "code": current_totp_code(secret)},
    )
    assert dis.status_code == 200
    assert dis.json()["mfa_enabled"] is False


def test_support_help_tickets(client):
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "support_user@example.com",
            "full_name": "Usuario Soporte",
            "organization": "HelpTest SL",
            "password": "SupportPass#2026!",
        },
    ).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    info = client.get("/api/v1/support/info", headers=headers)
    assert info.status_code == 200
    assert "@" in info.json()["support_email"]

    created = client.post(
        "/api/v1/support/tickets",
        headers=headers,
        json={
            "category": "licencia_selfhosted",
            "priority": "high",
            "subject": "Solicitud de presupuesto licencia Enterprise",
            "message": "Queremos instalar Urraka en nuestro servidor interno para 40 auditores.",
        },
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "open"

    listed = client.get("/api/v1/support/tickets", headers=headers)
    assert listed.status_code == 200
    assert len(listed.json()) >= 1
