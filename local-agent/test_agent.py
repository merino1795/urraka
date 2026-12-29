"""Tests for Urraka Sovereign Local Vault & Edge Scanner Agent."""

from __future__ import annotations

import io
import os
import tempfile

from fastapi.testclient import TestClient
from PIL import Image

_tmp = tempfile.TemporaryDirectory()
os.environ["URRAKA_VAULT_DIR"] = _tmp.name
os.environ["URRAKA_AGENT_TOKEN"] = "local-secret-token-2026"

import agent as agent_module  # noqa: E402


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=(14, 165, 233)).save(buf, format="PNG")
    return buf.getvalue()


def test_local_agent_vault_and_edge_scan():
    client = TestClient(agent_module.create_agent_app())

    # Health check reports sovereign privacy notice
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["token_protected"] is True

    # Unauthorized upload must be rejected (401)
    unauth = client.post(
        "/vault/upload",
        files={"file": ("rack.png", _png_bytes(), "image/png")},
    )
    assert unauth.status_code == 401

    headers = {"X-Agent-Token": "local-secret-token-2026"}

    # Upload valid PNG to sovereign local disk
    up = client.post(
        "/vault/upload",
        headers=headers,
        files={"file": ("rack.png", _png_bytes(), "image/png")},
        data={"control_code": "mp.if.1", "title": "Rack CPD"},
    )
    assert up.status_code == 201
    rec = up.json()
    assert len(rec["sha256_hash"]) == 64

    # Verify integrity & download locally
    ver = client.get(f"/vault/files/{rec['local_file_id']}/verify", headers=headers)
    assert ver.status_code == 200
    assert ver.json()["intact"] is True

    dl = client.get(f"/vault/files/{rec['local_file_id']}", headers=headers)
    assert dl.status_code == 200
    assert dl.content == _png_bytes()

    # Edge scan a simulated massive log locally with PII scrubbing
    dump = (
        "INFO ok\n" * 5000
        + "CRITICAL CVE-2025-24201 jailbreak Cydia backup unencrypted user maria@corp.es DNI 12345678Z password=TopSecret99\n"
    ).encode("utf-8")
    scan = client.post(
        "/edge/scan-massive",
        headers=headers,
        files={"file": ("iphone_edge_dump.log", dump, "text/plain")},
    )
    assert scan.status_code == 200
    data = scan.json()
    assert data["processed_locally"] is True
    assert data["units_scanned"] >= 5001
    assert data["pii_redacted_count"] >= 3
    assert all("maria@corp.es" not in f["snippet"] for f in data["extracted_findings"])
    assert all("TopSecret99" not in f["snippet"] for f in data["extracted_findings"])

    # Cleanup
    d = client.delete(f"/vault/files/{rec['local_file_id']}", headers=headers)
    assert d.status_code == 204

    # Defensive read-only host posture & secret hygiene check
    posture = client.get("/defensive/host-posture", headers=headers)
    assert posture.status_code == 200
    assert posture.json()["read_only_check"] is True

    secret_file = os.path.join(_tmp.name, "leaky.env")
    with open(secret_file, "w", encoding="utf-8") as fh:
        fh.write("DB_PASSWORD=VeryRealSecretPassword12345!\n")
    hygiene = client.post("/defensive/secret-hygiene", headers=headers, data={"scan_dir": _tmp.name})
    assert hygiene.status_code == 200
    h_data = hygiene.json()
    assert h_data["exposures_found"] >= 1
    assert "VeryRealSecretPassword12345!" not in str(h_data)

    # Automatic read-only server config collector (scrubs secrets locally before leaving PC!)
    nginx_file = os.path.join(_tmp.name, "nginx.conf")
    with open(nginx_file, "w", encoding="utf-8") as fh:
        fh.write("server_tokens on;\nssl_protocols TLSv1 TLSv1.2;\n")
    cfg_scan = client.post(
        "/defensive/scan-configs",
        headers=headers,
        data={"scan_dir": _tmp.name, "include_system_paths": "false"},
    )
    assert cfg_scan.status_code == 200, cfg_scan.text
    c_data = cfg_scan.json()
    assert c_data["files_collected"] >= 2
    assert c_data["secrets_scrubbed_locally"] >= 1
    assert "VeryRealSecretPassword12345!" not in str(c_data)
    assert "__URRAKA_REDACTED_SECRET__" in str(c_data)

    _tmp.cleanup()
