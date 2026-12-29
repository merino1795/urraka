"""Audit projects & control evaluations endpoints."""

from __future__ import annotations

from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.licensing import enforce_active_subscription
from app.models import AuditControl, AuditProject, Framework, Tenant, User
from app.routers.tenant import compute_tenant_usage
from app.schemas import (
    AuditControlOut,
    AuditControlUpdate,
    AuditGapAnalysisOut,
    AuditProjectCreate,
    AuditProjectDetailOut,
    AuditProjectOut,
    AuditProjectUpdate,
    AuditStats,
    ControlGapReason,
    DomainStat,
    FrameworkGapOut,
    QuestionnaireSubmitRequest,
)
from app.security import (
    get_authorized_audit,
    get_authorized_control,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)

router = APIRouter(prefix="/api/v1/audits", tags=["Auditorías y Controles"])


def compute_audit_stats(audit: AuditProject) -> AuditStats:
    controls = audit.controls
    counts = defaultdict(int)
    evidence_count = 0
    maturity_sum = 0
    applicable_count = 0

    by_domain_raw: dict[str, dict[str, int]] = defaultdict(
        lambda: {"total": 0, "compliant": 0, "partial": 0, "non_compliant": 0, "pending": 0, "not_applicable": 0}
    )

    for c in controls:
        counts[c.status] += 1
        evidence_count += len(c.evidences)
        dom = by_domain_raw[c.domain]
        dom["total"] += 1
        dom[c.status] += 1
        if c.status != "not_applicable":
            applicable_count += 1
            maturity_sum += c.maturity_level

    weighted_score = counts["compliant"] + 0.5 * counts["partial"]
    compliance_rate = round((weighted_score / applicable_count) * 100, 1) if applicable_count else 0.0
    avg_maturity = round(maturity_sum / applicable_count, 2) if applicable_count else 0.0

    by_domain: list[DomainStat] = []
    for domain_name, d in by_domain_raw.items():
        dom_applicable = d["total"] - d["not_applicable"]
        dom_score = d["compliant"] + 0.5 * d["partial"]
        dom_rate = round((dom_score / dom_applicable) * 100, 1) if dom_applicable else 0.0
        by_domain.append(
            DomainStat(
                domain=domain_name,
                total=d["total"],
                compliant=d["compliant"],
                partial=d["partial"],
                non_compliant=d["non_compliant"],
                pending=d["pending"],
                not_applicable=d["not_applicable"],
                compliance_rate=dom_rate,
            )
        )

    return AuditStats(
        total_controls=len(controls),
        compliant=counts["compliant"],
        partial=counts["partial"],
        non_compliant=counts["non_compliant"],
        pending=counts["pending"],
        not_applicable=counts["not_applicable"],
        evidence_count=evidence_count,
        compliance_rate=compliance_rate,
        avg_maturity=avg_maturity,
        by_domain=by_domain,
    )


def _audit_framework_codes(audit: AuditProject) -> list[str]:
    if audit.framework_codes_csv:
        codes = [c.strip().upper() for c in audit.framework_codes_csv.split(",") if c.strip()]
        if codes:
            return codes
    return [audit.framework.code] if audit.framework else []


def compute_gap_analysis(db: Session, audit: AuditProject) -> AuditGapAnalysisOut:
    """Analyze every selected framework in the audit and explain WHY each non-compliant framework fails."""
    fw_codes = _audit_framework_codes(audit)
    fw_rows = db.scalars(select(Framework).where(Framework.code.in_(fw_codes))).all() if fw_codes else []
    fw_name_map = {fw.code: f"{fw.name} ({fw.version})" for fw in fw_rows}

    grouped: dict[str, list[AuditControl]] = defaultdict(list)
    default_code = audit.framework.code if audit.framework else (fw_codes[0] if fw_codes else "GENERAL")
    for ctrl in audit.controls:
        code = (ctrl.framework_code or default_code).upper()
        grouped[code].append(ctrl)

    ordered_codes = list(dict.fromkeys(fw_codes + list(grouped.keys())))
    by_framework: list[FrameworkGapOut] = []

    for code in ordered_codes:
        ctrls = grouped.get(code, [])
        counts = defaultdict(int)
        gaps: list[ControlGapReason] = []
        applicable = 0

        for c in ctrls:
            counts[c.status] += 1
            if c.status == "not_applicable":
                continue
            applicable += 1
            ev_count = len(c.evidences)

            if c.status != "compliant":
                reasons: list[str] = []
                if c.status == "non_compliant":
                    reasons.append("Incumplimiento declarado/detectado en la evaluación.")
                elif c.status == "partial":
                    reasons.append("Implantación incompleta o parcial (no cubre todos los requisitos del control).")
                elif c.status == "pending":
                    reasons.append("Control todavía pendiente de evaluación o sin respuesta en el cuestionario.")

                if ev_count == 0:
                    reasons.append(f"Faltan evidencias documentales o gráficas ({c.expected_evidence}).")
                if c.maturity_level <= 2 and c.status != "pending":
                    reasons.append(f"Nivel de madurez bajo ({c.maturity_level}/5).")
                if c.findings.strip():
                    reasons.append(f"Detalle registrado: {c.findings.strip()[:260]}")
                elif c.field_notes.strip():
                    reasons.append(f"Nota de campo/cuestionario: {c.field_notes.strip()[:220]}")

                action = (
                    c.recommendations.strip()[:300]
                    if c.recommendations.strip()
                    else f"Implantar la medida ({c.guidance[:180]}) y aportar: {c.expected_evidence[:180]}"
                )
                gaps.append(
                    ControlGapReason(
                        control_id=c.id,
                        code=c.code,
                        title=c.title,
                        domain=c.domain,
                        criticality=c.criticality,
                        status=c.status,
                        maturity_level=c.maturity_level,
                        evidence_count=ev_count,
                        why_not_compliant=" ".join(reasons),
                        action_required=action,
                    )
                )

        weighted = counts["compliant"] + 0.5 * counts["partial"]
        rate = round((weighted / applicable) * 100, 1) if applicable else 0.0
        fully = applicable > 0 and len(gaps) == 0

        if fully:
            verdict = f"Cumplimiento completo ({rate}%): todos los controles aplicables de {code} están conformes."
        else:
            crit_gaps = sum(1 for g in gaps if g.criticality in {"critical", "high"})
            verdict = (
                f"No se cumple por completo ({rate}%): faltan {len(gaps)} control(es) por cerrar "
                f"({counts['non_compliant']} no conformes, {counts['partial']} parciales, {counts['pending']} pendientes; "
                f"{crit_gaps} de criticidad alta/crítica)."
            )

        sev_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
        status_order = {"non_compliant": 0, "partial": 1, "pending": 2}
        gaps.sort(key=lambda g: (status_order.get(g.status, 9), sev_order.get(g.criticality, 9)))

        by_framework.append(
            FrameworkGapOut(
                framework_code=code,
                framework_name=fw_name_map.get(code, code),
                total_controls=len(ctrls),
                compliant=counts["compliant"],
                partial=counts["partial"],
                non_compliant=counts["non_compliant"],
                pending=counts["pending"],
                not_applicable=counts["not_applicable"],
                compliance_rate=rate,
                fully_compliant=fully,
                summary_verdict=verdict,
                gaps=gaps,
            )
        )

    stats = compute_audit_stats(audit)
    incomplete = sum(1 for f in by_framework if not f.fully_compliant)
    return AuditGapAnalysisOut(
        audit_id=audit.id,
        audit_name=audit.name,
        overall_compliance_rate=stats.compliance_rate,
        all_frameworks_compliant=(len(by_framework) > 0 and incomplete == 0),
        frameworks_total=len(by_framework),
        frameworks_incomplete=incomplete,
        by_framework=by_framework,
    )


def _serialize_audit(audit: AuditProject, include_controls: bool = False):
    stats = compute_audit_stats(audit)
    fw_codes = _audit_framework_codes(audit)
    base_data = {
        "id": audit.id,
        "owner_id": audit.owner_id,
        "framework_id": audit.framework_id,
        "framework_code": " + ".join(fw_codes) if len(fw_codes) > 1 else (fw_codes[0] if fw_codes else ""),
        "framework_codes": fw_codes,
        "framework_name": audit.framework.name if audit.framework else "",
        "name": audit.name,
        "organization": audit.organization,
        "scope": audit.scope,
        "auditor_lead": audit.auditor_lead,
        "status": audit.status,
        "executive_summary": audit.executive_summary,
        "created_at": audit.created_at,
        "updated_at": audit.updated_at,
        "stats": stats,
    }
    if include_controls:
        base_data["controls"] = [AuditControlOut.model_validate(c) for c in audit.controls]
        return AuditProjectDetailOut(**base_data)
    return AuditProjectOut(**base_data)


@router.get("", response_model=list[AuditProjectOut])
def list_audits(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(AuditProject)
        .where(AuditProject.tenant_id == current_user.tenant_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
        .order_by(AuditProject.updated_at.desc())
    )

    audits = db.scalars(stmt).all()
    return [_serialize_audit(a, include_controls=False) for a in audits]


@router.post("", response_model=AuditProjectDetailOut, status_code=status.HTTP_201_CREATED)
def create_audit(
    payload: AuditProjectCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    enforce_active_subscription(db)
    tenant = db.get(Tenant, current_user.tenant_id)
    usage = compute_tenant_usage(db, current_user.tenant_id)
    if tenant and usage.audits_used >= tenant.max_audits:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Límite de auditorías alcanzado ({tenant.max_audits}) en el plan {tenant.plan.upper()}. Actualiza tu plan SaaS.",
        )

    requested_codes = [c.strip().upper() for c in payload.framework_codes if c.strip()]
    if not requested_codes and payload.framework_code:
        requested_codes = [payload.framework_code.strip().upper()]
    requested_codes = list(dict.fromkeys(requested_codes))
    if not requested_codes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Debes seleccionar al menos una normativa para crear la auditoría.",
        )

    frameworks = db.scalars(
        select(Framework)
        .where(Framework.code.in_(requested_codes))
        .options(selectinload(Framework.controls))
    ).all()
    fw_by_code = {f.code: f for f in frameworks}
    missing = [c for c in requested_codes if c not in fw_by_code]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Normativa(s) no encontrada(s): {', '.join(missing)}",
        )

    primary_fw = fw_by_code[requested_codes[0]]
    audit = AuditProject(
        tenant_id=current_user.tenant_id,
        owner_id=current_user.id,
        framework_id=primary_fw.id,
        framework_codes_csv=",".join(requested_codes),
        name=payload.name.strip(),
        organization=payload.organization.strip(),
        scope=payload.scope.strip(),
        auditor_lead=(payload.auditor_lead.strip() or current_user.full_name),
        status="in_progress",
    )
    db.add(audit)
    db.flush()

    for code in requested_codes:
        fw = fw_by_code[code]
        for tmpl in fw.controls:
            db.add(
                AuditControl(
                    audit_id=audit.id,
                    template_id=tmpl.id,
                    framework_code=fw.code,
                    code=tmpl.code,
                    domain=tmpl.domain,
                    title=tmpl.title,
                    description=tmpl.description,
                    guidance=tmpl.guidance,
                    expected_evidence=tmpl.expected_evidence,
                    criticality=tmpl.criticality,
                )
            )

    record_audit_log(
        db,
        action="audit.created",
        resource_type="audit_project",
        resource_id=audit.id,
        details=f"Auditoría '{audit.name}' creada bajo normativa(s): {', '.join(requested_codes)}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    loaded = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit.id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    return _serialize_audit(loaded, include_controls=True)


@router.get("/{audit_id}", response_model=AuditProjectDetailOut)
def get_audit(
    audit_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    audit = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    return _serialize_audit(audit, include_controls=True)


@router.patch("/{audit_id}", response_model=AuditProjectDetailOut)
def update_audit(
    audit_id: str,
    payload: AuditProjectUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    audit = get_authorized_audit(db, audit_id, current_user)
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(audit, field, value.strip() if isinstance(value, str) else value)

    record_audit_log(
        db,
        action="audit.updated",
        resource_type="audit_project",
        resource_id=audit.id,
        details=f"Campos actualizados: {', '.join(updates.keys())}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    loaded = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    return _serialize_audit(loaded, include_controls=True)


@router.delete("/{audit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_audit(
    audit_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.storage import delete_evidence_bytes

    require_write_role(current_user)
    audit = get_authorized_audit(db, audit_id, current_user)
    loaded = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(selectinload(AuditProject.controls).selectinload(AuditControl.evidences))
    )
    if loaded:
        for ctrl in loaded.controls:
            for ev in ctrl.evidences:
                delete_evidence_bytes(ev)

    audit_name = audit.name
    db.delete(audit)
    record_audit_log(
        db,
        action="audit.deleted",
        resource_type="audit_project",
        resource_id=audit_id,
        details=f"Auditoría '{audit_name}' eliminada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()


@router.patch("/controls/{control_id}", response_model=AuditControlOut)
def update_control(
    control_id: str,
    payload: AuditControlUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    control = get_authorized_control(db, control_id, current_user)
    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(control, field, value.strip() if isinstance(value, str) else value)

    record_audit_log(
        db,
        action="control.updated",
        resource_type="audit_control",
        resource_id=control.id,
        details=f"Control {control.code} actualizado (estado={control.status}, madurez={control.maturity_level})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    loaded = db.scalar(
        select(AuditControl)
        .where(AuditControl.id == control_id)
        .options(selectinload(AuditControl.evidences))
    )
    return AuditControlOut.model_validate(loaded)


@router.get("/{audit_id}/gap-analysis", response_model=AuditGapAnalysisOut)
def get_audit_gap_analysis(
    audit_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Per-framework compliance breakdown showing which frameworks are NOT fully compliant and WHY."""
    get_authorized_audit(db, audit_id, current_user)
    audit = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    return compute_gap_analysis(db, audit)


@router.post("/{audit_id}/questionnaire", response_model=AuditGapAnalysisOut)
def submit_guided_questionnaire(
    audit_id: str,
    payload: QuestionnaireSubmitRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Batch-apply guided questionnaire answers and immediately return per-framework gap analysis."""
    require_write_role(current_user)
    enforce_active_subscription(db)
    get_authorized_audit(db, audit_id, current_user)

    audit = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    by_id = {c.id: c for c in audit.controls}

    answer_map = {
        "yes": ("compliant", 4),
        "partial": ("partial", 2),
        "no": ("non_compliant", 1),
        "na": ("not_applicable", 0),
    }

    updated = 0
    for item in payload.answers:
        ctrl = by_id.get(item.control_id)
        if not ctrl:
            continue
        next_status, default_mat = answer_map[item.answer]
        ctrl.status = next_status
        ctrl.maturity_level = item.maturity_level if item.maturity_level is not None else default_mat
        clean_note = item.notes.strip()
        if clean_note:
            ctrl.field_notes = clean_note

        # Auto-populate clear initial finding/recommendation for gaps if empty
        if next_status == "non_compliant" and not ctrl.findings.strip():
            ctrl.findings = (
                f"Cuestionario guiado: el control {ctrl.code} ({ctrl.title}) no está implantado."
                + (f" Detalle: {clean_note}" if clean_note else "")
            )
            ctrl.recommendations = (
                f"Implantar de forma prioritaria ({ctrl.guidance}) y recopilar evidencias ({ctrl.expected_evidence})."
            )
        elif next_status == "partial" and not ctrl.findings.strip():
            ctrl.findings = (
                f"Cuestionario guiado: el control {ctrl.code} ({ctrl.title}) se cumple solo parcialmente."
                + (f" Detalle: {clean_note}" if clean_note else "")
            )
            ctrl.recommendations = (
                f"Completar los requisitos pendientes ({ctrl.guidance}) y adjuntar evidencias verificables."
            )
        elif next_status == "compliant" and clean_note and not ctrl.findings.strip():
            ctrl.findings = f"Cuestionario guiado: implantación declarada como conforme. Detalle: {clean_note}"
        updated += 1

    record_audit_log(
        db,
        action="audit.questionnaire_submitted",
        resource_type="audit_project",
        resource_id=audit.id,
        details=f"Cuestionario guiado procesado: {updated} control(es) evaluados",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    refreshed = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
        )
    )
    return compute_gap_analysis(db, refreshed)
