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


def test_config_bundle_and_collector_scripts(client):
    token, _, _ = register_and_login(client, "bundle_qa@example.com", full_name="Server Admin")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Download Linux Bash and Windows PowerShell read-only collector scripts
    sh = client.get("/api/v1/tech-audit/collector-script/linux", headers=headers)
    assert sh.status_code == 200
    assert "urraka_server_snapshot.json" in sh.text
    assert "__URRAKA_REDACTED_SECRET__" in sh.text

    ps = client.get("/api/v1/tech-audit/collector-script/windows", headers=headers)
    assert ps.status_code == 200
    assert "urraka_server_snapshot.json" in ps.text
    assert "__URRAKA_REDACTED_SECRET__" in ps.text

    # 2. Submit a multi-file server config bundle with locally-scrubbed secrets
    bundle_resp = client.post(
        "/api/v1/tech-audit/analyze-config-bundle",
        headers=headers,
        json={
            "server_name": "srv-prod-01",
            "os_info": "Linux Ubuntu 24.04",
            "secrets_scrubbed_locally": 1,
            "files": [
                {"filename": "/etc/ssh/sshd_config", "content": "PermitRootLogin yes\nPasswordAuthentication yes\n"},
                {"filename": ".env", "content": "DEBUG=true\nDB_PASSWORD=__URRAKA_REDACTED_SECRET__\n"},
                {"filename": "/etc/nginx/nginx.conf", "content": "server_tokens off;\nssl_protocols TLSv1.2 TLSv1.3;\n"},
            ],
        },
    )
    assert bundle_resp.status_code == 200, bundle_resp.text
    data = bundle_resp.json()
    assert data["files_scanned"] == 3
    assert data["critical_count"] >= 2
    assert data["secrets_redacted_count"] >= 1
    assert any(f["filename"] == ".env" and f["rule_id"] == "APP-004" for f in data["findings"])
    assert "__URRAKA_REDACTED_SECRET__" not in bundle_resp.text

