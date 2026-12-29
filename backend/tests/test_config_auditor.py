"""Tests for Defensive Server & Configuration File Hardening Auditor."""

from __future__ import annotations

from tests.conftest import register_and_login


def test_config_auditor_detects_ssh_nginx_docker_and_redacts_secrets(client):
    token, _, _ = register_and_login(client, "hardening_qa@example.com", full_name="Hardening Auditor")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Insecure sshd_config
    ssh_conf = (
        "# OpenSSH Server Config\n"
        "Port 22\n"
        "PermitRootLogin yes\n"
        "PasswordAuthentication yes\n"
        "PermitEmptyPasswords yes\n"
        "X11Forwarding yes\n"
    )
    r_ssh = client.post(
        "/api/v1/tech-audit/analyze-config",
        headers=headers,
        json={"filename": "sshd_config", "content": ssh_conf},
    )
    assert r_ssh.status_code == 200, r_ssh.text
    d_ssh = r_ssh.json()
    assert d_ssh["detected_type"] == "ssh"
    assert d_ssh["critical_count"] >= 2
    assert any(f["rule_id"] == "SSH-001" for f in d_ssh["findings"])
    assert any(f["rule_id"] == "SSH-002" for f in d_ssh["findings"])

    # 2. Insecure .env / app config — MUST detect DEBUG=true, CORS=*, AND redact hardcoded secret!
    env_conf = (
        "APP_DEBUG=true\n"
        "CORS_ORIGINS=*\n"
        "NODE_TLS_REJECT_UNAUTHORIZED=0\n"
        "DB_PASSWORD=SuperSecretDemoPass999!\n"
    )
    r_env = client.post(
        "/api/v1/tech-audit/analyze-config-file",
        headers=headers,
        files={"file": (".env.production", env_conf.encode("utf-8"), "text/plain")},
    )
    assert r_env.status_code == 200, r_env.text
    d_env = r_env.json()
    assert d_env["detected_type"] == "env"
    assert d_env["findings_count"] >= 4
    # Hardcoded secret MUST NEVER be echoed back in plain text!
    assert "SuperSecretDemoPass999!" not in r_env.text
    assert "[SECRET_REDACTED]" in r_env.text

    # 3. Clean hardened nginx.conf -> high score, 0 critical/high
    clean_nginx = (
        "server_tokens off;\n"
        "ssl_protocols TLSv1.2 TLSv1.3;\n"
        "autoindex off;\n"
    )
    r_ok = client.post(
        "/api/v1/tech-audit/analyze-config",
        headers=headers,
        json={"filename": "nginx.conf", "content": clean_nginx},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["score"] == 100
    assert r_ok.json()["findings_count"] == 0
