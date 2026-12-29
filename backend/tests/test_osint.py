"""Tests for Passive OSINT Domain Intelligence Assistant & Anti-SSRF Guardrails."""

from __future__ import annotations

from app import osint_domain
from tests.conftest import register_and_login


def test_osint_blocks_internal_localhost_and_ip_targets(client):
    token, _, _ = register_and_login(client, "osint_sec@example.com", full_name="OSINT Tester")
    headers = {"Authorization": f"Bearer {token}"}

    for bad_target in ["localhost", "127.0.0.1", "169.254.169.254", "intranet.local", "https://10.0.0.5/admin"]:
        resp = client.post("/api/v1/osint/domain", headers=headers, json={"domain": bad_target})
        assert resp.status_code == 422, f"{bad_target} should be rejected: {resp.status_code} {resp.text}"


def test_osint_passive_domain_collection_organization_and_tenant_isolation(client, monkeypatch):
    # Mock external passive lookups so test runs deterministically offline in CI/sandbox
    monkeypatch.setattr(
        osint_domain,
        "_collect_dns",
        lambda _c, _d: {
            "a": ["93.184.216.34"],
            "aaaa": [],
            "mx": ["10 aspmx.l.google.com"],
            "ns": ["ns1.cloudflare.com", "ns2.cloudflare.com"],
            "caa": [],
            "txt_count": 2,
            "spf": "v=spf1 include:_spf.google.com ~all",
            "dmarc": "",
            "dmarc_policy": "missing",
            "mail_provider": "Google Workspace",
        },
    )
    monkeypatch.setattr(
        osint_domain,
        "_collect_rdap",
        lambda _c, _d: {
            "available": True,
            "registrar": "Demo Registrar SL",
            "created_at": "2018-04-10T00:00:00Z",
            "expires_at": "2028-04-10T00:00:00Z",
            "updated_at": "2026-01-05T00:00:00Z",
            "statuses": ["clientTransferProhibited"],
        },
    )
    monkeypatch.setattr(
        osint_domain,
        "_collect_tls",
        lambda _d: {
            "available": True,
            "protocol": "TLSv1.3",
            "issuer": "Let's Encrypt",
            "subject_cn": "ejemplo-publico.es",
            "not_before": "Dec 01 00:00:00 2026 GMT",
            "not_after": "Mar 01 00:00:00 2027 GMT",
            "days_until_expiry": 62,
            "san_count": 2,
            "san_sample": ["ejemplo-publico.es", "www.ejemplo-publico.es"],
            "error": "",
        },
    )
    monkeypatch.setattr(
        osint_domain,
        "_collect_http_and_security_txt",
        lambda _c, _d: {
            "reachable": True,
            "final_url": "https://ejemplo-publico.es/",
            "status_code": 200,
            "https_enforced": True,
            "server_banner": "cloudflare",
            "powered_by": "PHP/8.1",
            "present_headers": [
                {"header": "strict-transport-security", "description": "HSTS", "value": "max-age=31536000"}
            ],
            "missing_headers": [
                {"header": "content-security-policy", "description": "CSP", "severity": "medium"},
                {"header": "x-frame-options", "description": "XFO", "severity": "medium"},
            ],
            "has_security_txt": False,
            "has_robots_txt": True,
        },
    )
    monkeypatch.setattr(
        osint_domain,
        "_collect_ct_subdomains",
        lambda _c, _d: ["app.ejemplo-publico.es", "dev.ejemplo-publico.es", "mail.ejemplo-publico.es"],
    )

    token_a, _, _ = register_and_login(client, "osint_a@example.com", full_name="Empresa A")
    headers_a = {"Authorization": f"Bearer {token_a}"}

    resp = client.post(
        "/api/v1/osint/domain",
        headers=headers_a,
        json={"domain": "https://www.ejemplo-publico.es/inicio"},
    )
    assert resp.status_code == 201, resp.text
    rep = resp.json()
    assert rep["domain"] == "ejemplo-publico.es"
    assert 0 <= rep["score"] < 100
    assert rep["dns"]["mail_provider"] == "Google Workspace"
    assert rep["tls"]["protocol"] == "TLSv1.3"
    assert len(rep["subdomains"]) == 3
    assert any("DMARC" in f["title"] for f in rep["findings"])
    assert any("subdominio" in f["title"].lower() for f in rep["findings"])

    # Export organized Markdown dossier
    md = client.get(f"/api/v1/osint/reports/{rep['id']}/markdown", headers=headers_a)
    assert md.status_code == 200
    assert "Dossier OSINT Pasivo — ejemplo-publico.es" in md.text

    # Strict multi-tenant isolation: Tenant B MUST NOT access Tenant A's OSINT report
    token_b, _, _ = register_and_login(client, "osint_b@example.com", full_name="Empresa B")
    headers_b = {"Authorization": f"Bearer {token_b}"}
    assert client.get("/api/v1/osint/reports", headers=headers_b).json() == []
    assert client.get(f"/api/v1/osint/reports/{rep['id']}/markdown", headers=headers_b).status_code == 404
