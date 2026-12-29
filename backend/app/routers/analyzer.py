"""Streaming Massive Document Analysis endpoints (handles 55,000+ page forensic/audit files)."""

from __future__ import annotations

from collections import Counter, defaultdict
import json

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.licensing import enforce_active_subscription
from app.large_doc_analyzer import (
    _synthesize_with_ai,
    analyze_large_document_file,
    stream_upload_to_tempfile,
)
from app.models import AuditControl, AuditProject, DocumentAnalysis, User
from app.routers.ai_config import get_or_create_ai_config
from app.schemas import (
    ApplyAnalysisResponse,
    DocumentAnalysisOut,
    EdgeAnalysisRegister,
    ExtractedFindingItem,
    MappedControlSuggestion,
)
from app.security import (
    consume_ai_quota,
    get_authorized_audit,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)

router = APIRouter(prefix="/api/v1/analyzer", tags=["Análisis IA de Documentos Masivos"])


def _serialize_analysis(rec: DocumentAnalysis) -> DocumentAnalysisOut:
    try:
        findings = [ExtractedFindingItem(**item) for item in json.loads(rec.extracted_findings_json or "[]")]
    except Exception:
        findings = []
    try:
        mapped = [MappedControlSuggestion(**item) for item in json.loads(rec.mapped_controls_json or "[]")]
    except Exception:
        mapped = []

    return DocumentAnalysisOut(
        id=rec.id,
        audit_id=rec.audit_id,
        original_filename=rec.original_filename,
        file_format=rec.file_format,
        size_bytes=rec.size_bytes,
        sha256_hash=rec.sha256_hash,
        total_units=rec.total_units,
        units_scanned=rec.units_scanned,
        unit_label=rec.unit_label,
        relevant_hits_count=rec.relevant_hits_count,
        pii_redacted_count=rec.pii_redacted_count,
        processing_ms=rec.processing_ms,
        provider_used=rec.provider_used,
        ai_summary=rec.ai_summary,
        extracted_findings=findings,
        mapped_controls=mapped,
        created_at=rec.created_at,
    )


@router.get("/audits/{audit_id}", response_model=list[DocumentAnalysisOut])
def list_analyses(
    audit_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    enforce_active_subscription(db)
    get_authorized_audit(db, audit_id, current_user)
    consume_ai_quota(db, current_user)
    records = db.scalars(
        select(DocumentAnalysis)
        .where(DocumentAnalysis.audit_id == audit_id)
        .order_by(DocumentAnalysis.created_at.desc())
    ).all()
    return [_serialize_analysis(r) for r in records]


@router.post(
    "/audits/{audit_id}/analyze",
    response_model=DocumentAnalysisOut,
    status_code=status.HTTP_201_CREATED,
)
async def analyze_massive_document(
    audit_id: str,
    request: Request,
    file: UploadFile = File(...),
    user_focus: str = Form(default=""),
    max_pages: int = Form(default=100000),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    enforce_active_subscription(db)
    get_authorized_audit(db, audit_id, current_user)
    consume_ai_quota(db, current_user)
    audit = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls),
        )
    )

    tmp_path, sanitized, ext, size_bytes, sha256_hash = await stream_upload_to_tempfile(file)
    user_ai_cfg = get_or_create_ai_config(db, current_user)
    try:
        result = analyze_large_document_file(
            tmp_path=tmp_path,
            sanitized_filename=sanitized,
            ext=ext,
            size_bytes=size_bytes,
            sha256_hash=sha256_hash,
            audit=audit,
            max_pages=max(1, min(max_pages, 500000)),
            user_focus=user_focus.strip()[:500],
            user_ai_config=user_ai_cfg,
        )
    finally:
        # Immediately remove temporary raw dump so ephemeral Render disk never fills up
        tmp_path.unlink(missing_ok=True)

    rec = DocumentAnalysis(
        tenant_id=current_user.tenant_id,
        audit_id=audit.id,
        uploaded_by_id=current_user.id,
        original_filename=result["original_filename"],
        file_format=result["file_format"],
        size_bytes=result["size_bytes"],
        sha256_hash=result["sha256_hash"],
        total_units=result["total_units"],
        units_scanned=result["units_scanned"],
        unit_label=result["unit_label"],
        relevant_hits_count=result["relevant_hits_count"],
        pii_redacted_count=result["pii_redacted_count"],
        processing_ms=result["processing_ms"],
        provider_used=result["provider_used"],
        ai_summary=result["ai_summary"],
        extracted_findings_json=result["extracted_findings_json"],
        mapped_controls_json=result["mapped_controls_json"],
    )
    db.add(rec)
    db.flush()

    record_audit_log(
        db,
        action="analyzer.massive_document_processed",
        resource_type="document_analysis",
        resource_id=rec.id,
        details=(
            f"Archivo '{rec.original_filename}' ({rec.units_scanned}/{rec.total_units} {rec.unit_label}, "
            f"{rec.relevant_hits_count} hallazgos, {rec.pii_redacted_count} PII redactados, "
            f"SHA-256={rec.sha256_hash[:12]}...)"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_analysis(rec)


@router.post(
    "/audits/{audit_id}/register-edge",
    response_model=DocumentAnalysisOut,
    status_code=status.HTTP_201_CREATED,
)
def register_edge_massive_analysis(
    audit_id: str,
    payload: EdgeAnalysisRegister,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Synthesize AI findings from an edge-scanned file (scanned 100% on client's PC/Local Agent, 0 raw bytes uploaded)."""
    require_write_role(current_user)
    enforce_active_subscription(db)
    get_authorized_audit(db, audit_id, current_user)
    consume_ai_quota(db, current_user)

    audit = db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(selectinload(AuditProject.framework), selectinload(AuditProject.controls))
    )
    user_ai_cfg = get_or_create_ai_config(db, current_user)

    findings_dicts = [f.model_dump() for f in payload.extracted_findings]
    cat_counts: Counter[str] = Counter(f["category"] for f in findings_dicts)
    ctrl_by_code = {c.code: c for c in audit.controls}
    default_code = audit.controls[0].code if audit.controls else ""

    mapped_hits: dict[str, list[dict]] = defaultdict(list)
    for f in findings_dicts:
        codes = [c for c in f.get("matched_control_codes", []) if c in ctrl_by_code]
        if not codes and default_code:
            codes = [default_code]
            f["matched_control_codes"] = codes
        for c in codes:
            mapped_hits[c].append(f)

    mapped_controls: list[dict] = []
    for code, hits in mapped_hits.items():
        ctrl = ctrl_by_code[code]
        has_crit = any(h["severity"] == "critical" for h in hits)
        mapped_controls.append(
            {
                "control_code": code,
                "control_title": ctrl.title,
                "hit_count": len(hits),
                "suggested_status": "non_compliant" if has_crit else "partial",
                "summary_note": (
                    f"[Escaneo Soberano Local '{payload.original_filename}' | SHA-256:{payload.sha256_hash[:12]}] "
                    f"{len(hits)} hallazgo(s) extraído(s) en origen sin subir el archivo a la nube."
                ),
            }
        )

    ai_summary, provider_used = _synthesize_with_ai(
        audit=audit,
        filename=payload.original_filename,
        total_units=payload.units_scanned,
        units_scanned=payload.units_scanned,
        unit_label=payload.unit_label,
        relevant_hits=payload.relevant_hits_count,
        pii_redacted=payload.pii_redacted_count,
        category_counts=cat_counts,
        top_findings=findings_dicts,
        mapped_controls=mapped_controls,
        user_focus=payload.user_focus,
        user_ai_config=user_ai_cfg,
    )

    rec = DocumentAnalysis(
        tenant_id=current_user.tenant_id,
        audit_id=audit.id,
        uploaded_by_id=current_user.id,
        original_filename=payload.original_filename,
        file_format=payload.file_format,
        size_bytes=payload.size_bytes,
        sha256_hash=payload.sha256_hash.lower(),
        total_units=payload.units_scanned,
        units_scanned=payload.units_scanned,
        unit_label=payload.unit_label,
        relevant_hits_count=payload.relevant_hits_count,
        pii_redacted_count=payload.pii_redacted_count,
        processing_ms=payload.processing_ms,
        provider_used=f"{provider_used} (edge-sovereign)",
        ai_summary=ai_summary,
        extracted_findings_json=json.dumps(findings_dicts, ensure_ascii=False),
        mapped_controls_json=json.dumps(mapped_controls, ensure_ascii=False),
    )
    db.add(rec)
    db.flush()
    record_audit_log(
        db,
        action="analyzer.edge_sovereign_registered",
        resource_type="document_analysis",
        resource_id=rec.id,
        details=f"Escaneo soberano local '{rec.original_filename}' ({rec.units_scanned} {rec.unit_label}, 0 bytes subidos)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_analysis(rec)


@router.post("/{analysis_id}/apply", response_model=ApplyAnalysisResponse)
def apply_analysis_to_controls(
    analysis_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Apply AI-extracted findings from a massive document directly into matching audit controls."""
    require_write_role(current_user)
    rec = db.get(DocumentAnalysis, analysis_id)
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Análisis no encontrado.")
    get_authorized_audit(db, rec.audit_id, current_user)

    mapped = json.loads(rec.mapped_controls_json or "[]")
    controls = db.scalars(select(AuditControl).where(AuditControl.audit_id == rec.audit_id)).all()
    by_code = {c.code: c for c in controls}

    updated_codes: list[str] = []
    for item in mapped:
        code = item.get("control_code")
        ctrl = by_code.get(code)
        if not ctrl:
            continue
        note = item.get("summary_note", "")
        if note and note not in ctrl.findings:
            ctrl.findings = f"{ctrl.findings}\n\n{note}".strip() if ctrl.findings else note
        if ctrl.status == "pending":
            suggested = item.get("suggested_status", "partial")
            if suggested in {"compliant", "partial", "non_compliant", "pending", "not_applicable"}:
                ctrl.status = suggested
        updated_codes.append(code)

    record_audit_log(
        db,
        action="analyzer.applied_to_controls",
        resource_type="document_analysis",
        resource_id=rec.id,
        details=f"Hallazgos aplicados a {len(updated_codes)} controles: {', '.join(updated_codes)}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return ApplyAnalysisResponse(updated_controls=len(updated_codes), control_codes=updated_codes)


@router.delete("/{analysis_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_analysis(
    analysis_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    rec = db.get(DocumentAnalysis, analysis_id)
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Análisis no encontrado.")
    get_authorized_audit(db, rec.audit_id, current_user)
    fname = rec.original_filename
    db.delete(rec)
    record_audit_log(
        db,
        action="analyzer.deleted",
        resource_type="document_analysis",
        resource_id=analysis_id,
        details=f"Análisis de '{fname}' eliminado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
