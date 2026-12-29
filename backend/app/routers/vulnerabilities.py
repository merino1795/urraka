"""Vulnerability Manager API — Register, Classify, Prioritize & Propose Corrective Measures with Nerdix."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai_assistant import _call_llm_if_configured
from app.database import get_db
from app.licensing import enforce_active_subscription
from app.models import User, UserAIConfig, Vulnerability
from app.routers.ai_config import get_or_create_ai_config
from app.security import (
    get_authorized_audit,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)

router = APIRouter(prefix="/api/v1/vulnerabilities", tags=["Gestor de Vulnerabilidades"])

SeverityType = Literal["critical", "high", "medium", "low"]
LevelType = Literal["high", "medium", "low"]
VulnStatusType = Literal["open", "in_progress", "mitigated", "resolved", "accepted_risk"]
CategoryType = Literal[
    "red_y_puertos",
    "servidor_config",
    "aplicacion_web",
    "sistema_operativo",
    "correo_phishing",
    "privacidad_datos",
    "acceso_identidad",
    "movil_mdm",
]

CATEGORY_META: dict[str, tuple[str, list[str], str]] = {
    "red_y_puertos": (
        "Red y Puertos Expuestos",
        ["ENS:mp.com.1", "ISO:A.8.20", "NIS2:Art.21"],
        "1. Restringir el puerto afectado en el firewall para que solo acepte tráfico interno o vía VPN.\n"
        "2. Desactivar servicios heredados sin cifrado (Telnet/FTP/SMBv1) y exigir TLS 1.2+/SSH.\n"
        "3. Verificar tras el cambio que el puerto deja de aparecer expuesto desde fuera.",
    ),
    "servidor_config": (
        "Configuración de Servidor",
        ["ENS:op.exp.3", "ISO:A.8.9", "NIS2:Art.21"],
        "1. Aplicar endurecimiento (hardening): deshabilitar acceso root directo, modos DEBUG y cifrados antiguos.\n"
        "2. Fijar versiones exactas de imágenes/paquetes y rotar cualquier clave que estuviera en texto plano.\n"
        "3. Re-escanear la configuración con el recolector de Urraka para confirmar nota >= 85/100.",
    ),
    "aplicacion_web": (
        "Aplicación Web / API",
        ["ENS:mp.s.2", "ISO:A.8.26", "RGPD:Art.32"],
        "1. Aplicar el parche oficial del framework/servidor web o validar estrictamente las entradas del usuario.\n"
        "2. Activar cabeceras de seguridad (HSTS, CSP, X-Frame-Options, X-Content-Type-Options) y limitar CORS.\n"
        "3. Realizar una prueba defensiva de regresión antes de cerrar la vulnerabilidad.",
    ),
    "sistema_operativo": (
        "Sistema Operativo / Parches CVE",
        ["ENS:op.exp.4", "ISO:A.8.8", "NIS2:Art.21"],
        "1. Crear copia de seguridad / snapshot previo a la actualización.\n"
        "2. Instalar el parche oficial de seguridad del fabricante o distribución (apt/dnf/Windows Update).\n"
        "3. Reiniciar el servicio afectado y verificar la versión parcheada con evidencia para auditoría.",
    ),
    "correo_phishing": (
        "Correo Electrónico y Phishing",
        ["ENS:op.com.1", "ISO:A.6.3", "NIS2:Art.21"],
        "1. Configurar y endurecer SPF, DKIM y DMARC (avanzando hasta p=quarantine / p=reject).\n"
        "2. Bloquear adjuntos ejecutables/macros peligrosos en la pasarela de correo.\n"
        "3. Alertar y formar a los usuarios afectados sin abrir enlaces ni adjuntos sospechosos.",
    ),
    "privacidad_datos": (
        "Privacidad y Datos Personales (RGPD)",
        ["RGPD:Art.32", "RGPD:Art.5", "ISO:A.5.34"],
        "1. Cifrar inmediatamente el almacenamiento/backup afectado (AES-256) y restringir accesos (mínimo privilegio).\n"
        "2. Evaluar con el DPO si ha habido exposición real de datos personales (notificación AEPD < 72h Art. 33).\n"
        "3. Aplicar plazos de conservación y borrado seguro de datos obsoletos.",
    ),
    "acceso_identidad": (
        "Accesos, Contraseñas e Identidad (IAM/2FA)",
        ["ENS:op.acc.5", "ISO:A.8.5", "NIS2:Art.21"],
        "1. Activar verificación en dos pasos (2FA/MFA TOTP o llave FIDO2) de forma obligatoria.\n"
        "2. Rotar contraseñas comprometidas o compartidas y eliminar cuentas inactivas.\n"
        "3. Activar bloqueo temporal frente a fuerza bruta y alertas de inicios de sesión anómalos.",
    ),
    "movil_mdm": (
        "Dispositivos Móviles (iOS / Android / MDM)",
        ["ENS:mp.eq.1", "ISO:A.8.1", "RGPD:Art.32"],
        "1. Enrolar el dispositivo en gestión corporativa (MDM) con cifrado obligatorio y PIN robusto.\n"
        "2. Actualizar iOS/Android a la última versión con parches y activar copias de seguridad cifradas.\n"
        "3. Revocar acceso corporativo en terminales con jailbreak/root o perfiles desconocidos.",
    ),
}


class VulnerabilityCreate(BaseModel):
    title: str = Field(min_length=3, max_length=220)
    asset_name: str = Field(default="Sistema Corporativo", min_length=2, max_length=160)
    cve_id: str = Field(default="", max_length=40)
    category: CategoryType = "servidor_config"
    severity: SeverityType = "high"
    cvss_score: float | None = Field(default=None, ge=0.0, le=10.0)
    exploitability: LevelType = "medium"
    business_impact: LevelType = "high"
    description: str = Field(default="", max_length=4000)
    remediation_plan: str = Field(default="", max_length=4000)
    responsible: str = Field(default="", max_length=120)
    due_date: str = Field(default="", max_length=32)
    audit_id: str | None = None
    source: str = Field(default="manual", max_length=32)


class VulnerabilityUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=220)
    asset_name: str | None = Field(default=None, min_length=2, max_length=160)
    cve_id: str | None = Field(default=None, max_length=40)
    category: CategoryType | None = None
    severity: SeverityType | None = None
    cvss_score: float | None = Field(default=None, ge=0.0, le=10.0)
    exploitability: LevelType | None = None
    business_impact: LevelType | None = None
    status: VulnStatusType | None = None
    description: str | None = Field(default=None, max_length=4000)
    remediation_plan: str | None = Field(default=None, max_length=4000)
    responsible: str | None = Field(default=None, max_length=120)
    due_date: str | None = Field(default=None, max_length=32)


def _compute_priority(
    severity: str,
    cvss_score: float | None,
    exploitability: str,
    business_impact: str,
) -> tuple[int, int, str, int]:
    """Return (cvss_x10, priority_score_0_100, priority_rank_label, sla_days)."""
    sev_default_cvss = {"critical": 9.4, "high": 7.8, "medium": 5.4, "low": 2.8}
    cvss = float(cvss_score) if cvss_score is not None else sev_default_cvss.get(severity, 6.0)
    cvss = max(0.0, min(10.0, cvss))

    sev_pts = {"critical": 48, "high": 36, "medium": 22, "low": 10}.get(severity, 22)
    exp_pts = {"high": 18, "medium": 10, "low": 4}.get(exploitability, 10)
    imp_pts = {"high": 18, "medium": 10, "low": 4}.get(business_impact, 10)
    cvss_pts = round(cvss * 1.6)  # up to 16 pts

    score = max(1, min(100, sev_pts + exp_pts + imp_pts + cvss_pts))
    if score >= 80:
        return round(cvss * 10), score, "P1 - Urgente (24-72h)", 3
    if score >= 60:
        return round(cvss * 10), score, "P2 - Alta (7 días)", 7
    if score >= 38:
        return round(cvss * 10), score, "P3 - Media (30 días)", 30
    return round(cvss * 10), score, "P4 - Baja (90 días)", 90


def _propose_remediation_with_nerdix(
    *,
    title: str,
    asset_name: str,
    cve_id: str,
    category: str,
    severity: str,
    priority_rank: str,
    description: str,
    user_ai_config: UserAIConfig | None,
) -> tuple[str, str]:
    cat_label, controls, base_steps = CATEGORY_META.get(
        category,
        ("Seguridad General", ["ENS:op.exp.4", "ISO:A.8.8"], "1. Evaluar alcance.\n2. Aplicar parche/mitigación.\n3. Verificar cierre."),
    )
    cve_note = f"Referencia {cve_id}: consulta el boletín oficial del fabricante y verifica si tu versión ya incluye backport.\n" if cve_id else ""
    fallback = (
        f"Plan correctivo sugerido por Nerdix ({priority_rank} · {cat_label}):\n"
        f"{cve_note}"
        f"{base_steps}\n"
        f"Normativas vinculadas: {', '.join(controls)}."
    )

    prompt = (
        "Eres Nerdix, asistente defensivo de ciberseguridad de Urraka. Propón un plan de medidas correctivas "
        "claro, en español sencillo y paso a paso (máximo 5 puntos concretos + cómo comprobar que quedó arreglado) "
        "para la siguiente vulnerabilidad. No incluyas exploits ni pasos ofensivos.\n\n"
        f"Título: {title}\nActivo afectado: {asset_name}\nCVE: {cve_id or 'N/A'}\n"
        f"Categoría: {cat_label} | Gravedad: {severity} | Prioridad: {priority_rank}\n"
        f"Detalle: {description or 'Sin detalle adicional'}"
    )
    ai_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    return (ai_text or fallback), (provider or "nerdix-vuln-engine")


def _serialize(v: Vulnerability) -> dict[str, Any]:
    cat_label = CATEGORY_META.get(v.category, ("General", [], ""))[0]
    return {
        "id": v.id,
        "audit_id": v.audit_id,
        "title": v.title,
        "asset_name": v.asset_name,
        "cve_id": v.cve_id,
        "category": v.category,
        "category_label": cat_label,
        "severity": v.severity,
        "cvss_score": round(v.cvss_score / 10.0, 1),
        "exploitability": v.exploitability,
        "business_impact": v.business_impact,
        "priority_score": v.priority_score,
        "priority_rank": v.priority_rank,
        "status": v.status,
        "description": v.description,
        "remediation_plan": v.remediation_plan,
        "responsible": v.responsible,
        "due_date": v.due_date,
        "mapped_controls": [c for c in (v.mapped_controls_csv or "").split(",") if c],
        "source": v.source,
        "provider_used": v.provider_used,
        "created_at": v.created_at.isoformat(),
        "updated_at": v.updated_at.isoformat(),
    }


@router.get("")
def list_vulnerabilities(
    status_filter: str = "all",
    severity_filter: str = "all",
    audit_id: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Vulnerability).where(Vulnerability.tenant_id == current_user.tenant_id)
    if status_filter != "all":
        stmt = stmt.where(Vulnerability.status == status_filter)
    if severity_filter != "all":
        stmt = stmt.where(Vulnerability.severity == severity_filter)
    if audit_id:
        stmt = stmt.where(Vulnerability.audit_id == audit_id)

    rows = db.scalars(stmt.order_by(Vulnerability.priority_score.desc(), Vulnerability.created_at.desc())).all()

    # Put unresolved items above resolved/accepted items while preserving priority order
    open_states = {"open", "in_progress"}
    rows_sorted = sorted(rows, key=lambda r: (0 if r.status in open_states else 1, -r.priority_score))

    all_tenant_rows = db.scalars(
        select(Vulnerability).where(Vulnerability.tenant_id == current_user.tenant_id)
    ).all()
    p1_open = sum(1 for r in all_tenant_rows if r.status in open_states and r.priority_rank.startswith("P1"))
    open_count = sum(1 for r in all_tenant_rows if r.status in open_states)
    resolved_count = sum(1 for r in all_tenant_rows if r.status in {"mitigated", "resolved"})

    return {
        "summary": {
            "total": len(all_tenant_rows),
            "open_or_in_progress": open_count,
            "urgent_p1_open": p1_open,
            "resolved_or_mitigated": resolved_count,
        },
        "items": [_serialize(r) for r in rows_sorted],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_vulnerability(
    payload: VulnerabilityCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    enforce_active_subscription(db)
    if payload.audit_id:
        get_authorized_audit(db, payload.audit_id, current_user)

    cvss_x10, p_score, p_rank, sla_days = _compute_priority(
        payload.severity, payload.cvss_score, payload.exploitability, payload.business_impact
    )
    due = payload.due_date.strip() or (datetime.now(timezone.utc) + timedelta(days=sla_days)).strftime("%Y-%m-%d")
    controls = CATEGORY_META.get(payload.category, ("General", [], ""))[1]

    remediation = payload.remediation_plan.strip()
    provider = "manual"
    if not remediation:
        ai_cfg = get_or_create_ai_config(db, current_user)
        remediation, provider = _propose_remediation_with_nerdix(
            title=payload.title.strip(),
            asset_name=payload.asset_name.strip(),
            cve_id=payload.cve_id.strip().upper(),
            category=payload.category,
            severity=payload.severity,
            priority_rank=p_rank,
            description=payload.description.strip(),
            user_ai_config=ai_cfg,
        )

    rec = Vulnerability(
        tenant_id=current_user.tenant_id,
        audit_id=payload.audit_id,
        created_by_id=current_user.id,
        title=payload.title.strip(),
        asset_name=payload.asset_name.strip(),
        cve_id=payload.cve_id.strip().upper(),
        category=payload.category,
        severity=payload.severity,
        cvss_score=cvss_x10,
        exploitability=payload.exploitability,
        business_impact=payload.business_impact,
        priority_score=p_score,
        priority_rank=p_rank,
        status="open",
        description=payload.description.strip(),
        remediation_plan=remediation,
        responsible=payload.responsible.strip(),
        due_date=due,
        mapped_controls_csv=",".join(controls),
        source=payload.source,
        provider_used=provider,
    )
    db.add(rec)
    db.flush()

    record_audit_log(
        db,
        action="vulnerability.created",
        resource_type="vulnerability",
        resource_id=rec.id,
        details=f"Vulnerabilidad '{rec.title}' registrada ({rec.priority_rank}, score={rec.priority_score})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize(rec)


@router.patch("/{vuln_id}")
def update_vulnerability(
    vuln_id: str,
    payload: VulnerabilityUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    rec = db.get(Vulnerability, vuln_id)
    if not rec or rec.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Vulnerabilidad no encontrada.")

    updates = payload.model_dump(exclude_unset=True)
    recalc_needed = False
    for k, v in updates.items():
        if k == "cvss_score" and v is not None:
            rec.cvss_score = round(float(v) * 10)
            recalc_needed = True
        elif k in {"severity", "exploitability", "business_impact"} and v is not None:
            setattr(rec, k, v)
            recalc_needed = True
        elif k == "category" and v is not None:
            rec.category = v
            controls = CATEGORY_META.get(v, ("General", [], ""))[1]
            rec.mapped_controls_csv = ",".join(controls)
        elif k == "cve_id" and v is not None:
            rec.cve_id = v.strip().upper()
        elif v is not None:
            setattr(rec, k, v.strip() if isinstance(v, str) else v)

    if recalc_needed:
        cvss_x10, p_score, p_rank, _ = _compute_priority(
            rec.severity, rec.cvss_score / 10.0, rec.exploitability, rec.business_impact
        )
        rec.cvss_score = cvss_x10
        rec.priority_score = p_score
        rec.priority_rank = p_rank

    record_audit_log(
        db,
        action="vulnerability.updated",
        resource_type="vulnerability",
        resource_id=rec.id,
        details=f"Vulnerabilidad '{rec.title}' actualizada (estado={rec.status}, prioridad={rec.priority_rank})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize(rec)


@router.post("/{vuln_id}/propose-fix")
def propose_vulnerability_remediation(
    vuln_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Ask Nerdix to generate or refine step-by-step corrective measures for a vulnerability."""
    require_write_role(current_user)
    rec = db.get(Vulnerability, vuln_id)
    if not rec or rec.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Vulnerabilidad no encontrada.")

    ai_cfg = get_or_create_ai_config(db, current_user)
    plan, provider = _propose_remediation_with_nerdix(
        title=rec.title,
        asset_name=rec.asset_name,
        cve_id=rec.cve_id,
        category=rec.category,
        severity=rec.severity,
        priority_rank=rec.priority_rank,
        description=rec.description,
        user_ai_config=ai_cfg,
    )
    rec.remediation_plan = plan
    rec.provider_used = provider

    record_audit_log(
        db,
        action="vulnerability.remediation_proposed",
        resource_type="vulnerability",
        resource_id=rec.id,
        details=f"Nerdix ({provider}) propuso medidas correctivas para '{rec.title}'",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize(rec)


@router.delete("/{vuln_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_vulnerability(
    vuln_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    rec = db.get(Vulnerability, vuln_id)
    if not rec or rec.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Vulnerabilidad no encontrada.")
    title = rec.title
    db.delete(rec)
    record_audit_log(
        db,
        action="vulnerability.deleted",
        resource_type="vulnerability",
        resource_id=vuln_id,
        details=f"Vulnerabilidad '{title}' eliminada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()


@router.get("/export/markdown", response_class=PlainTextResponse)
def export_vulnerabilities_markdown(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(Vulnerability)
        .where(Vulnerability.tenant_id == current_user.tenant_id)
        .order_by(Vulnerability.priority_score.desc(), Vulnerability.created_at.desc())
    ).all()

    lines = [
        "# Plan Priorizado de Remediación de Vulnerabilidades — Urraka",
        "",
        f"- **Total registradas**: {len(rows)}",
        f"- **Fecha de generación**: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}",
        "",
    ]
    for idx, v in enumerate(rows, start=1):
        s = _serialize(v)
        lines.extend(
            [
                f"## {idx}. [{s['priority_rank']}] {s['title']}",
                f"- **Activo afectado**: {s['asset_name']} | **Categoría**: {s['category_label']} | **CVE**: {s['cve_id'] or 'N/A'}",
                f"- **Gravedad**: {s['severity'].upper()} (CVSS {s['cvss_score']}) | **Puntuación prioridad**: {s['priority_score']}/100 | **Estado**: {s['status']}",
                f"- **Responsable**: {s['responsible'] or 'Sin asignar'} | **Fecha límite sugerida**: {s['due_date'] or '—'}",
                f"- **Normativas**: {', '.join(s['mapped_controls']) or '—'}",
                "",
                f"**Descripción**: {s['description'] or 'Sin descripción adicional.'}",
                "",
                "**Medidas correctivas propuestas**:",
                s["remediation_plan"] or "Pendiente de definir.",
                "",
                "---",
                "",
            ]
        )

    return PlainTextResponse(
        "\n".join(lines),
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="Urraka_Plan_Vulnerabilidades.md"'},
    )
