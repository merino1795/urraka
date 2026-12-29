"""Frameworks, audits, control updates, magic-byte file security & SHA-256 chain of custody tests."""

from __future__ import annotations

import io

from PIL import Image

from tests.conftest import register_and_login


def _make_png_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (120, 80), color=(14, 165, 233))
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_all_four_frameworks_seeded(client):
    token, _, _ = register_and_login(client, "fw_tester@example.com")
    resp = client.get("/api/v1/frameworks", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 200
    codes = {fw["code"] for fw in resp.json()}
    assert {"ENS", "ISO27001", "RGPD", "NIS2"}.issubset(codes)


def test_evidence_magic_bytes_rejects_spoofed_file(client):
    token, _, _ = register_and_login(client, "upload_sec@example.com")
    audit = client.post(
        "/api/v1/audits",
        headers={"Authorization": f"Bearer {token}"},
        json={"framework_code": "ISO27001", "name": "Test Magic Bytes", "organization": "ACME"},
    ).json()
    control_id = audit["controls"][0]["id"]

    # Fake PNG containing HTML/XSS payload must be rejected
    spoofed = client.post(
        f"/api/v1/evidences/controls/{control_id}",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": ("evil.png", b"<script>alert(1)</script>", "image/png")},
        data={"title": "Fake PNG", "source": "web"},
    )
    assert spoofed.status_code == 400

    # Disallowed executable extension must be rejected
    exe = client.post(
        f"/api/v1/evidences/controls/{control_id}",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": ("malware.exe", b"MZ\x90\x00", "application/octet-stream")},
    )
    assert exe.status_code == 400


def test_valid_evidence_upload_download_and_sha256_integrity(client):
    token, _, _ = register_and_login(client, "custody@example.com")
    audit = client.post(
        "/api/v1/audits",
        headers={"Authorization": f"Bearer {token}"},
        json={"framework_code": "RGPD", "name": "Auditoría RGPD 2026", "organization": "DatosSeguros SL"},
    ).json()
    control_id = audit["controls"][0]["id"]
    png_bytes = _make_png_bytes()

    up = client.post(
        f"/api/v1/evidences/controls/{control_id}",
        headers={"Authorization": f"Bearer {token}"},
        files={"file": ("rack_cpd_foto.png", png_bytes, "image/png")},
        data={"title": "Foto Rack Cerrado", "notes": "Tomada con móvil en sala CPD", "source": "mobile"},
    )
    assert up.status_code == 201, up.text
    ev = up.json()
    assert ev["file_kind"] == "image"
    assert ev["source"] == "mobile"
    assert len(ev["sha256_hash"]) == 64

    # Verify cryptographic integrity
    ver = client.get(
        f"/api/v1/evidences/{ev['id']}/verify",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert ver.status_code == 200
    assert ver.json()["intact"] is True

    # Download securely
    dl = client.get(
        f"/api/v1/evidences/{ev['id']}/download",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert dl.status_code == 200
    assert dl.content == png_bytes
    assert dl.headers["x-content-type-options"] == "nosniff"
    assert "attachment" in dl.headers["content-disposition"]


def test_multi_framework_audit_questionnaire_and_gap_analysis(client):
    token, _, _ = register_and_login(client, "multi_fw_user@example.com")
    headers = {"Authorization": f"Bearer {token}"}

    # Create a single audit combining ENS + RGPD + NIS2
    created = client.post(
        "/api/v1/audits",
        headers=headers,
        json={
            "framework_codes": ["ENS", "RGPD", "NIS2"],
            "name": "Auditoría Integral Multi-Normativa 2026",
            "organization": "MultiCorp SA",
            "scope": "Todos los sistemas",
        },
    )
    assert created.status_code == 201, created.text
    audit = created.json()
    assert audit["framework_codes"] == ["ENS", "RGPD", "NIS2"]
    controls = audit["controls"]
    fw_set = {c["framework_code"] for c in controls}
    assert fw_set == {"ENS", "RGPD", "NIS2"}

    # Answer guided questionnaire: all ENS -> yes, RGPD -> partial, NIS2 -> no
    q_answers = []
    for c in controls:
        if c["framework_code"] == "ENS":
            q_answers.append({"control_id": c["id"], "answer": "yes", "notes": "Implantado y auditado"})
        elif c["framework_code"] == "RGPD":
            q_answers.append({"control_id": c["id"], "answer": "partial", "notes": "Falta actualizar RAT"})
        else:
            q_answers.append({"control_id": c["id"], "answer": "no", "notes": "Pendiente de plan NIS2"})

    q_resp = client.post(
        f"/api/v1/audits/{audit['id']}/questionnaire",
        headers=headers,
        json={"answers": q_answers},
    )
    assert q_resp.status_code == 200, q_resp.text
    gap = q_resp.json()
    assert gap["frameworks_total"] == 3
    assert gap["frameworks_incomplete"] == 2
    assert gap["all_frameworks_compliant"] is False

    by_fw = {f["framework_code"]: f for f in gap["by_framework"]}
    assert by_fw["ENS"]["fully_compliant"] is True
    assert by_fw["RGPD"]["fully_compliant"] is False
    assert by_fw["NIS2"]["fully_compliant"] is False
    assert len(by_fw["NIS2"]["gaps"]) > 0
    assert "Faltan evidencias" in by_fw["NIS2"]["gaps"][0]["why_not_compliant"]
