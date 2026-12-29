"""Passive OSINT Domain Assistant API — Collect, Organize, Persist & Export Public Domain Intel."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.licensing import enforce_active_subscription
from app.models import OsintReport, User
from app.osint_domain import run_passive_domain_osint
from app.routers.ai_config import get_or_create_ai_config
from app.security import (
    get_authorized_audit,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)

router = APIRouter(prefix="/api/v1/osint", tags=["Asistente OSINT Pasivo de Dominios"])


class OsintDomainRequest(BaseModel):
    domain: str = Field(min_length=3, max_length=255)
    audit_id: str | None = None


def _serialize(rec: OsintReport) -> dict[str, Any]:
    try:
        data = json.loads(rec.report_json or "{}")
    except Exception:
        data = {}
    return {
        "id": rec.id,
        "audit_id": rec.audit_id,
        "domain": rec.domain,
        "score": rec.score,
        "grade": rec.grade,
        "provider_used": rec.provider_used,
        "nerdix_summary": rec.nerdix_summary,
        "dns": data.get("dns", {}),
        "rdap": data.get("rdap", {}),
        "tls": data.get("tls", {}),
        "http": data.get("http", {}),
        "subdomains": data.get("subdomains", []),
        "findings": data.get("findings", []),
        "mapped_controls": data.get("mapped_controls", []),
        "created_at": rec.created_at.isoformat(),
    }


@router.get("/reports")
def list_osint_reports(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(OsintReport)
        .where(OsintReport.tenant_id == current_user.tenant_id)
        .order_by(OsintReport.created_at.desc())
        .limit(40)
    ).all()
    return [_serialize(r) for r in rows]


@router.post("/domain", status_code=status.HTTP_201_CREATED)
def analyze_public_domain(
    payload: OsintDomainRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    enforce_active_subscription(db)
    if payload.audit_id:
        get_authorized_audit(db, payload.audit_id, current_user)

    ai_cfg = get_or_create_ai_config(db, current_user)
    result = run_passive_domain_osint(payload.domain, user_ai_config=ai_cfg)

    rec = OsintReport(
        tenant_id=current_user.tenant_id,
        audit_id=payload.audit_id,
        created_by_id=current_user.id,
        domain=result["domain"],
        score=int(result["score"]),
        grade=str(result["grade"]),
        provider_used=str(result["provider_used"]),
        nerdix_summary=str(result["nerdix_summary"]),
        report_json=json.dumps(result, ensure_ascii=False),
    )
    db.add(rec)
    db.flush()

    record_audit_log(
        db,
        action="osint.domain_analyzed",
        resource_type="osint_report",
        resource_id=rec.id,
        details=f"OSINT pasivo sobre '{rec.domain}': nota {rec.score}/100 ({rec.grade}), {len(result['findings'])} hallazgos",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize(rec)


@router.get("/reports/{report_id}/markdown", response_class=PlainTextResponse)
def export_osint_markdown(
    report_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.get(OsintReport, report_id)
    if not rec or rec.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Informe OSINT no encontrado.")

    rep = _serialize(rec)
    dns = rep["dns"]
    tls = rep["tls"]
    rdap = rep["rdap"]
    http = rep["http"]

    lines = [
        f"# Dossier OSINT Pasivo — {rep['domain']}",
        "",
        f"- **Fecha**: {rep['created_at']}",
        f"- **Puntuación de Higiene Pública**: **{rep['score']}/100 ({rep['grade']})**",
        f"- **Asistente**: {rep['provider_used']}",
        "",
        "## Resumen de Nerdix",
        rep["nerdix_summary"],
        "",
        "## 1. Registros DNS y Correo",
        f"- **IPv4 (A)**: {', '.join(dns.get('a', [])) or 'No detectado'}",
        f"- **IPv6 (AAAA)**: {', '.join(dns.get('aaaa', [])) or 'No detectado'}",
        f"- **Servidores DNS (NS)**: {', '.join(dns.get('ns', [])) or 'No detectado'}",
        f"- **Proveedor de Correo**: {dns.get('mail_provider', 'Desconocido')}",
        f"- **SPF**: `{dns.get('spf') or 'Ausente'}`",
        f"- **DMARC**: `{dns.get('dmarc') or 'Ausente'}` (política: `{dns.get('dmarc_policy', 'missing')}`)",
        f"- **CAA**: {', '.join(dns.get('caa', [])) or 'No configurado'}",
        "",
        "## 2. Registro Público del Dominio (RDAP)",
        f"- **Registrador**: {rdap.get('registrar') or 'No disponible'}",
        f"- **Alta**: {rdap.get('created_at') or 'No disponible'}",
        f"- **Caducidad**: {rdap.get('expires_at') or 'No disponible'}",
        "",
        "## 3. Certificado HTTPS / TLS",
        f"- **Estado**: {'Válido' if tls.get('available') else 'No disponible'} ({tls.get('protocol') or 'N/A'})",
        f"- **Emisor**: {tls.get('issuer') or 'N/A'}",
        f"- **Caduca**: {tls.get('not_after') or 'N/A'} ({tls.get('days_until_expiry')} días)",
        "",
        "## 4. Cabeceras Web y Buenas Prácticas",
        f"- **URL final**: {http.get('final_url') or 'No accesible'} (HTTP {http.get('status_code')})",
        f"- **security.txt**: {'Presente' if http.get('has_security_txt') else 'Ausente'} | **robots.txt**: {'Presente' if http.get('has_robots_txt') else 'Ausente'}",
        "",
        f"## 5. Subdominios Públicos (Transparencia de Certificados: {len(rep['subdomains'])})",
        *(f"- `{s}`" for s in rep["subdomains"][:40]),
        "",
        f"## 6. Recomendaciones y Hallazgos ({len(rep['findings'])})",
    ]
    for f in rep["findings"]:
        lines.append(f"### [{f['severity'].upper()}] {f['title']}")
        lines.append(f"- **Qué significa**: {f['plain_explanation']}")
        lines.append(f"- **Cómo mejorarlo**: {f['recommendation']}")
        lines.append("")

    return PlainTextResponse(
        "\n".join(lines),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="Urraka_OSINT_{rep["domain"]}.md"'},
    )


@router.delete("/reports/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_osint_report(
    report_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    rec = db.get(OsintReport, report_id)
    if not rec or rec.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Informe OSINT no encontrado.")
    domain = rec.domain
    db.delete(rec)
    record_audit_log(
        db,
        action="osint.report_deleted",
        resource_type="osint_report",
        resource_id=report_id,
        details=f"Informe OSINT de '{domain}' eliminado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
