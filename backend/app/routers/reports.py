"""Report export (PDF, DOCX, Markdown) and AI compliance drafting endpoints."""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.ai_assistant import draft_control_assessment, draft_executive_summary
from app.database import get_db
from app.licensing import enforce_active_subscription
from app.models import AuditControl, AuditProject, User
from app.reports import generate_docx_report, generate_markdown_report, generate_pdf_report
from app.routers.ai_config import get_or_create_ai_config
from app.schemas import AIDraftControlRequest, AIDraftControlResponse, AIDraftSummaryResponse
from app.security import (
    consume_ai_quota,
    get_authorized_audit,
    get_authorized_control,
    get_client_ip,
    get_current_user,
    record_audit_log,
)

router = APIRouter(prefix="/api/v1/reports", tags=["Informes y Asistente Nerdix"])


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


@router.get("/audits/{audit_id}/pdf")
def export_pdf(
    audit_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    get_authorized_audit(db, audit_id, current_user)
    enforce_active_subscription(db)
    audit = _load_full_audit(db, audit_id)
    pdf_bytes = generate_pdf_report(db, audit)

    record_audit_log(
        db,
        action="report.export_pdf",
        resource_type="audit_project",
        resource_id=audit.id,
        details=f"Informe PDF generado ({len(pdf_bytes)} B)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    filename = f"Urraka_{audit.framework.code}_{_slug(audit.name)}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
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
    docx_bytes = generate_docx_report(db, audit)

    record_audit_log(
        db,
        action="report.export_docx",
        resource_type="audit_project",
        resource_id=audit.id,
        details=f"Informe DOCX generado ({len(docx_bytes)} B)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    filename = f"Urraka_{audit.framework.code}_{_slug(audit.name)}.docx"
    return Response(
        content=docx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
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
    md_text = generate_markdown_report(audit)

    record_audit_log(
        db,
        action="report.export_markdown",
        resource_type="audit_project",
        resource_id=audit.id,
        details="Informe Markdown generado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    filename = f"Urraka_{audit.framework.code}_{_slug(audit.name)}.md"
    return Response(
        content=md_text.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
        },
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
