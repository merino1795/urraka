"""Report export (PDF, DOCX, Markdown), per-tenant Report Branding/Logo customization, and AI drafting."""

from __future__ import annotations

import base64
import io
import json
import re
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import Response
from PIL import Image as PILImage
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.ai_assistant import draft_control_assessment, draft_executive_summary
from app.database import get_db
from app.licensing import enforce_active_subscription
from app.models import AuditControl, AuditProject, Tenant, User
from app.reports import (
    generate_docx_report,
    generate_markdown_report,
    generate_pdf_report,
    normalize_report_branding,
)
from app.routers.ai_config import get_or_create_ai_config
from app.schemas import AIDraftControlRequest, AIDraftControlResponse, AIDraftSummaryResponse
from app.security import (
    consume_ai_quota,
    get_authorized_audit,
    get_authorized_control,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)

router = APIRouter(prefix="/api/v1/reports", tags=["Informes y Asistente Nerdix"])

MAX_LOGO_BYTES = 2 * 1024 * 1024  # 2 MB
ALLOWED_LOGO_MIMES = {"image/png", "image/jpeg", "image/webp"}


class ReportBrandingConfig(BaseModel):
    company_logo_data: str = ""
    report_template: Literal["executive", "corporate", "technical"] = "executive"
    page_size: Literal["A4", "LETTER"] = "A4"
    orientation: Literal["portrait", "landscape"] = "portrait"
    primary_color: str = Field(default="#0f172a", pattern=r"^#[0-9a-fA-F]{6}$")
    accent_color: str = Field(default="#0ea5e9", pattern=r"^#[0-9a-fA-F]{6}$")
    watermark_enabled: bool = False
    watermark_text: str = Field(default="CONFIDENCIAL", max_length=48)
    watermark_opacity: float = Field(default=0.10, ge=0.04, le=0.28)
    confidentiality_label: str = Field(default="CONFIDENCIAL", max_length=40)
    header_text: str = Field(default="", max_length=120)
    footer_text: str = Field(default="", max_length=140)
    show_urraka_branding: bool = True
    include_cover_page: bool = True
    include_executive_summary: bool = True
    include_domain_breakdown: bool = True
    include_evidence_images: bool = True
    include_evidence_hashes: bool = True
    include_massive_analyses: bool = True


class ReportBrandingUpdate(BaseModel):
    report_template: Literal["executive", "corporate", "technical"] | None = None
    page_size: Literal["A4", "LETTER"] | None = None
    orientation: Literal["portrait", "landscape"] | None = None
    primary_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    accent_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    watermark_enabled: bool | None = None
    watermark_text: str | None = Field(default=None, max_length=48)
    watermark_opacity: float | None = Field(default=None, ge=0.04, le=0.28)
    confidentiality_label: str | None = Field(default=None, max_length=40)
    header_text: str | None = Field(default=None, max_length=120)
    footer_text: str | None = Field(default=None, max_length=140)
    show_urraka_branding: bool | None = None
    include_cover_page: bool | None = None
    include_executive_summary: bool | None = None
    include_domain_breakdown: bool | None = None
    include_evidence_images: bool | None = None
    include_evidence_hashes: bool | None = None
    include_massive_analyses: bool | None = None


class CustomReportExportRequest(BaseModel):
    format: Literal["pdf", "docx", "markdown"] = "pdf"
    options: ReportBrandingUpdate | None = None


def _slug(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_-]+", "_", name).strip("_")
    return (cleaned or "informe")[:60]


def _load_full_audit(db: Session, audit_id: str) -> AuditProject:
    return db.scalar(
        select(AuditProject)
        .where(AuditProject.id == audit_id)
        .options(
            selectinload(AuditProject.framework),
            selectinload(AuditProject.controls).selectinload(AuditControl.evidences),
            selectinload(AuditProject.document_analyses),
        )
    )


def _get_tenant_branding(db: Session, tenant_id: str) -> tuple[Tenant | None, dict]:
    tenant = db.scalar(select(Tenant).where(Tenant.id == tenant_id))
    if not tenant:
        return None, normalize_report_branding(None)
    try:
        raw = json.loads(getattr(tenant, "report_branding_json", "{}") or "{}")
    except Exception:
        raw = {}
    return tenant, normalize_report_branding(raw)


def _save_tenant_branding(db: Session, tenant: Tenant, cfg: dict) -> dict:
    clean = normalize_report_branding(cfg)
    tenant.report_branding_json = json.dumps(clean, ensure_ascii=False)
    db.flush()
    return clean


@router.get("/branding", response_model=ReportBrandingConfig)
def get_report_branding(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _, cfg = _get_tenant_branding(db, current_user.tenant_id)
    return ReportBrandingConfig(**cfg)


@router.put("/branding", response_model=ReportBrandingConfig)
def update_report_branding(
    payload: ReportBrandingUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    tenant, current = _get_tenant_branding(db, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organización no encontrada.")

    updates = payload.model_dump(exclude_none=True)
    merged = {**current, **updates}
    saved = _save_tenant_branding(db, tenant, merged)
    record_audit_log(
        db,
        action="report.branding_updated",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Plantilla={saved['report_template']}, {saved['page_size']}/{saved['orientation']}, watermark={saved['watermark_enabled']}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return ReportBrandingConfig(**saved)


@router.post("/branding/logo", response_model=ReportBrandingConfig)
async def upload_company_logo(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Upload & sanitize company logo (PNG/JPG/WebP, max 2 MB, resized cleanly to max 480x200 preserving transparency)."""
    require_write_role(current_user)
    tenant, current = _get_tenant_branding(db, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organización no encontrada.")

    if (file.content_type or "").lower() not in ALLOWED_LOGO_MIMES:
        raise HTTPException(status_code=400, detail="Formato no admitido. Usa PNG (ideal con transparencia), JPG o WebP.")

    raw = await file.read(MAX_LOGO_BYTES + 1)
    if len(raw) == 0:
        raise HTTPException(status_code=400, detail="El archivo de logotipo está vacío.")
    if len(raw) > MAX_LOGO_BYTES:
        raise HTTPException(status_code=413, detail="El logotipo supera el tamaño máximo permitido de 2 MB.")

    try:
        with PILImage.open(io.BytesIO(raw)) as img:
            img.load()
            has_alpha = img.mode in ("RGBA", "LA") or ("transparency" in img.info)
            img = img.convert("RGBA" if has_alpha else "RGB")
            img.thumbnail((480, 200), PILImage.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            png_bytes = out.getvalue()
    except Exception:
        raise HTTPException(status_code=400, detail="La imagen del logotipo no es válida o está dañada.")

    data_uri = "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")
    saved = _save_tenant_branding(db, tenant, {**current, "company_logo_data": data_uri})
    record_audit_log(
        db,
        action="report.logo_uploaded",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Logo corporativo guardado ({len(png_bytes)} B PNG sin EXIF)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return ReportBrandingConfig(**saved)


@router.delete("/branding/logo", response_model=ReportBrandingConfig)
def delete_company_logo(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    tenant, current = _get_tenant_branding(db, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organización no encontrada.")

    saved = _save_tenant_branding(db, tenant, {**current, "company_logo_data": ""})
    record_audit_log(
        db,
        action="report.logo_deleted",
        resource_type="tenant",
        resource_id=tenant.id,
        details="Logo corporativo eliminado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return ReportBrandingConfig(**saved)


def _render_report_response(
    *,
    db: Session,
    audit: AuditProject,
    fmt: Literal["pdf", "docx", "markdown"],
    branding: dict,
    current_user: User,
    request: Request,
) -> Response:
    if fmt == "pdf":
        enforce_active_subscription(db)
        content = generate_pdf_report(db, audit, branding=branding)
        media_type = "application/pdf"
        ext = "pdf"
        action = "report.export_pdf"
    elif fmt == "docx":
        content = generate_docx_report(db, audit, branding=branding)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ext = "docx"
        action = "report.export_docx"
    else:
        content = generate_markdown_report(audit, branding=branding).encode("utf-8")
        media_type = "text/markdown; charset=utf-8"
        ext = "md"
        action = "report.export_markdown"

    record_audit_log(
        db,
        action=action,
        resource_type="audit_project",
        resource_id=audit.id,
        details=(
            f"Informe {fmt.upper()} generado ({len(content)} B, plantilla={branding['report_template']}, "
            f"{branding['page_size']}/{branding['orientation']}, watermark={branding['watermark_enabled']})"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    prefix = _slug(audit.organization) if not branding.get("show_urraka_branding", True) else "Urraka"
    filename = f"{prefix}_{audit.framework.code}_{_slug(audit.name)}.{ext}"
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/audits/{audit_id}/export")
def export_custom_report(
    audit_id: str,
    payload: CustomReportExportRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate a PDF, DOCX, or Markdown report merging tenant branding with optional per-download overrides."""
    get_authorized_audit(db, audit_id, current_user)
    audit = _load_full_audit(db, audit_id)
    _, base_branding = _get_tenant_branding(db, current_user.tenant_id)
    overrides = payload.options.model_dump(exclude_none=True) if payload.options else {}
    effective = normalize_report_branding({**base_branding, **overrides})
    return _render_report_response(
        db=db,
        audit=audit,
        fmt=payload.format,
        branding=effective,
        current_user=current_user,
        request=request,
    )


@router.get("/audits/{audit_id}/pdf")
def export_pdf(
    audit_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    audit = _load_full_audit(db, audit_id)
    _, branding = _get_tenant_branding(db, current_user.tenant_id)
    return _render_report_response(
        db=db, audit=audit, fmt="pdf", branding=branding, current_user=current_user, request=request
    )


@router.get("/audits/{audit_id}/docx")
def export_docx(
    audit_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    audit = _load_full_audit(db, audit_id)
    _, branding = _get_tenant_branding(db, current_user.tenant_id)
    return _render_report_response(
        db=db, audit=audit, fmt="docx", branding=branding, current_user=current_user, request=request
    )


@router.get("/audits/{audit_id}/markdown")
def export_markdown(
    audit_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    audit = _load_full_audit(db, audit_id)
    _, branding = _get_tenant_branding(db, current_user.tenant_id)
    return _render_report_response(
        db=db, audit=audit, fmt="markdown", branding=branding, current_user=current_user, request=request
    )


@router.post("/ai/draft-control", response_model=AIDraftControlResponse)
def ai_draft_control(
    payload: AIDraftControlRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    control = get_authorized_control(db, payload.control_id, current_user)
    enforce_active_subscription(db)
    consume_ai_quota(db, current_user)
    loaded_control = db.scalar(
        select(AuditControl)
        .where(AuditControl.id == control.id)
        .options(selectinload(AuditControl.evidences))
    )
    audit = _load_full_audit(db, control.audit_id)
    user_ai_cfg = get_or_create_ai_config(db, current_user)
    result = draft_control_assessment(audit, loaded_control, payload.extra_context, user_ai_config=user_ai_cfg)
    db.commit()
    return AIDraftControlResponse(**result)


@router.post("/ai/draft-summary/{audit_id}", response_model=AIDraftSummaryResponse)
def ai_draft_summary(
    audit_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    consume_ai_quota(db, current_user)
    audit = _load_full_audit(db, audit_id)
    user_ai_cfg = get_or_create_ai_config(db, current_user)
    result = draft_executive_summary(audit, user_ai_config=user_ai_cfg)
    db.commit()
    return AIDraftSummaryResponse(**result)
