"""Tests for Vulnerability Manager: register, classify, auto-prioritize, Nerdix fixes & tenant isolation."""

from __future__ import annotations

from tests.conftest import register_and_login


def test_vulnerability_register_prioritize_remediate_and_isolation(client):
    token_a, _, _ = register_and_login(client, "vuln_a@example.com", full_name="Resp Seguridad A")
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # 1. Register a LOW severity issue first
    r_low = client.post(
        "/api/v1/vulnerabilities",
        headers=headers_a,
        json={
            "title": "Falta cabecera Referrer-Policy en web corporativa",
            "asset_name": "Web Corporativa",
            "category": "aplicacion_web",
            "severity": "low",
            "exploitability": "low",
            "business_impact": "low",
            "description": "Cabecera informativa ausente.",
        },
    )
    assert r_low.status_code == 201, r_low.text
    v_low = r_low.json()
    assert v_low["priority_rank"].startswith("P4")
    assert len(v_low["remediation_plan"]) > 20

    # 2. Register a CRITICAL CVE issue -> MUST auto-rank P1 and sort BEFORE the low one!
    r_crit = client.post(
        "/api/v1/vulnerabilities",
        headers=headers_a,
        json={
            "title": "Apache httpd 2.4.49 vulnerable a Path Traversal",
            "asset_name": "Servidor Web Produccion",
            "cve_id": "CVE-2021-41773",
            "category": "sistema_operativo",
            "severity": "critical",
            "cvss_score": 9.8,
            "exploitability": "high",
            "business_impact": "high",
            "description": "Detectado en inventario autorizado.",
        },
    )
    assert r_crit.status_code == 201, r_crit.text
    v_crit = r_crit.json()
    assert v_crit["priority_rank"].startswith("P1")
    assert v_crit["priority_score"] >= 85
    assert "CVE-2021-41773" in v_crit["remediation_plan"]

    # 3. Listing returns P1 critical first and summary counters
    listed = client.get("/api/v1/vulnerabilities", headers=headers_a)
    assert listed.status_code == 200
    body = listed.json()
    assert body["summary"]["total"] == 2
    assert body["summary"]["urgent_p1_open"] == 1
    assert body["items"][0]["id"] == v_crit["id"]

    # 4. Ask Nerdix to propose/refresh fix and mark resolved
    fix = client.post(f"/api/v1/vulnerabilities/{v_crit['id']}/propose-fix", headers=headers_a)
    assert fix.status_code == 200
    assert fix.json()["remediation_plan"]

    upd = client.patch(
        f"/api/v1/vulnerabilities/{v_crit['id']}",
        headers=headers_a,
        json={"status": "resolved", "responsible": "Equipo Sistemas"},
    )
    assert upd.status_code == 200
    assert upd.json()["status"] == "resolved"

    # 5. Export Markdown prioritized plan
    md = client.get("/api/v1/vulnerabilities/export/markdown", headers=headers_a)
    assert md.status_code == 200
    assert "Plan Priorizado de Remediación de Vulnerabilidades" in md.text
    assert "CVE-2021-41773" in md.text

    # 6. Multi-tenant isolation: Tenant B sees 0 vulnerabilities and cannot touch Tenant A's
    token_b, _, _ = register_and_login(client, "vuln_b@example.com", full_name="Resp Seguridad B")
    headers_b = {"Authorization": f"Bearer {token_b}"}
    assert client.get("/api/v1/vulnerabilities", headers=headers_b).json()["items"] == []
    assert client.patch(f"/api/v1/vulnerabilities/{v_crit['id']}", headers=headers_b, json={"status": "open"}).status_code == 404
