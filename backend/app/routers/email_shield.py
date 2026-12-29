"""Email Security & Anti-Phishing API router (.eml upload, manual analysis, read-only IMAP/TLS)."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.email_shield import analyze_email_message, scan_imap_mailbox_readonly
from app.models import EmailSecurityAlert, User
from app.routers.ai_config import get_or_create_ai_config
from app.security import get_client_ip, get_current_user, record_audit_log, require_write_role

router = APIRouter(prefix="/api/v1/email-shield", tags=["Escudo de Correo Anti-Phishing"])


class ManualEmailAnalyzeRequest(BaseModel):
    subject: str = Field(default="", max_length=300)
    sender: str = Field(default="", max_length=255)
    reply_to: str = Field(default="", max_length=255)
    headers_text: str = Field(default="", max_length=12000)
    body_text: str = Field(default="", max_length=20000)
    attachments: list[str] = Field(default_factory=list)
    audit_id: str | None = None


class ImapScanRequest(BaseModel):
    imap_host: str = Field(min_length=3, max_length=255)
    imap_port: int = Field(default=993)
    username: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=255)
    folder: str = Field(default="INBOX", max_length=64)
    limit: int = Field(default=10, ge=1, le=25)
    audit_id: str | None = None


def _serialize_alert(rec: EmailSecurityAlert) -> dict:
    return {
        "id": rec.id,
        "audit_id": rec.audit_id,
        "source": rec.source,
        "subject": rec.subject,
        "sender_display": rec.sender_display,
        "reply_to": rec.reply_to,
        "risk_score": rec.risk_score,
        "verdict": rec.verdict,
        "auth_status": json.loads(rec.auth_status_json or "{}"),
        "indicators": json.loads(rec.indicators_json or "[]"),
        "suspicious_urls": json.loads(rec.suspicious_urls_json or "[]"),
        "nerdix_explanation": rec.nerdix_explanation,
        "recommended_action": rec.recommended_action,
        "mapped_controls": json.loads(rec.mapped_controls_json or "[]"),
        "created_at": rec.created_at,
    }


def _persist_alert(
    db: Session,
    *,
    user: User,
    source: str,
    audit_id: str | None,
    result: dict,
) -> EmailSecurityAlert:
    rec = EmailSecurityAlert(
        tenant_id=user.tenant_id,
        audit_id=audit_id,
        source=source,
        subject=result["subject"],
        sender_display=result["sender_display"],
        reply_to=result["reply_to"],
        risk_score=result["risk_score"],
        verdict=result["verdict"],
        auth_status_json=json.dumps(result["auth_status"], ensure_ascii=False),
        indicators_json=json.dumps(result["indicators"], ensure_ascii=False),
        suspicious_urls_json=json.dumps(result["suspicious_urls"], ensure_ascii=False),
        nerdix_explanation=result["nerdix_explanation"],
        recommended_action=result["recommended_action"],
        mapped_controls_json=json.dumps(result["mapped_controls"], ensure_ascii=False),
    )
    db.add(rec)
    db.flush()
    return rec


@router.get("/alerts")
def list_email_alerts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(EmailSecurityAlert)
        .where(EmailSecurityAlert.tenant_id == current_user.tenant_id)
        .order_by(EmailSecurityAlert.created_at.desc())
        .limit(40)
    ).all()
    return [_serialize_alert(r) for r in rows]


@router.post("/analyze", status_code=status.HTTP_201_CREATED)
def analyze_manual_email(
    payload: ManualEmailAnalyzeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = analyze_email_message(
        subject=payload.subject,
        sender=payload.sender,
        reply_to=payload.reply_to,
        headers_text=payload.headers_text,
        body_text=payload.body_text,
        attachments=payload.attachments,
        user_ai_config=ai_cfg,
    )
    rec = _persist_alert(db, user=current_user, source="manual", audit_id=payload.audit_id, result=result)
    record_audit_log(
        db,
        action="email_shield.analyzed",
        resource_type="email_alert",
        resource_id=rec.id,
        details=f"Correo analizado: riesgo {rec.risk_score}/100 ({rec.verdict})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_alert(rec)


@router.post("/analyze-eml", status_code=status.HTTP_201_CREATED)
async def analyze_eml_file(
    request: Request,
    file: UploadFile = File(...),
    audit_id: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    raw = await file.read()
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = analyze_email_message(raw_bytes=raw[: 5 * 1024 * 1024], user_ai_config=ai_cfg)
    rec = _persist_alert(db, user=current_user, source="eml", audit_id=audit_id, result=result)
    record_audit_log(
        db,
        action="email_shield.eml_analyzed",
        resource_type="email_alert",
        resource_id=rec.id,
        details=f"Archivo .eml analizado: riesgo {rec.risk_score}/100 ({rec.verdict})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_alert(rec)


@router.post("/imap/scan")
def scan_imap_mailbox(
    payload: ImapScanRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Connect ephemerally via IMAP/TLS (read-only, password never persisted) and alert on suspicious emails."""
    require_write_role(current_user)
    ai_cfg = get_or_create_ai_config(db, current_user)
    analyzed_list = scan_imap_mailbox_readonly(
        imap_host=payload.imap_host,
        imap_port=payload.imap_port,
        username=payload.username,
        password=payload.password,
        folder=payload.folder,
        limit=payload.limit,
        user_ai_config=ai_cfg,
    )

    saved = []
    suspicious_count = 0
    for item in analyzed_list:
        if item["verdict"] != "safe":
            suspicious_count += 1
            rec = _persist_alert(db, user=current_user, source="imap", audit_id=payload.audit_id, result=item)
            saved.append(_serialize_alert(rec))

    record_audit_log(
        db,
        action="email_shield.imap_scanned",
        resource_type="email_mailbox",
        resource_id=payload.imap_host,
        details=f"Escaneo IMAP solo lectura ({len(analyzed_list)} correos revisados, {suspicious_count} alertas sospechosas)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {
        "scanned_count": len(analyzed_list),
        "suspicious_count": suspicious_count,
        "alerts": saved,
        "all_results": analyzed_list,
    }
