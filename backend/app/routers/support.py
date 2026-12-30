"""Help & Support Ticket API with branded corporate email notifications & Admin replies."""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.mailer import send_transactional_email
from app.models import SupportTicket, Tenant, User
from app.security import get_client_ip, get_current_user, record_audit_log, require_platform_admin

router = APIRouter(prefix="/api/v1/support", tags=["Ayuda y Soporte"])

STATUS_LABELS: dict[str, str] = {
    "open": "Abierto",
    "in_progress": "En curso",
    "resolved": "Resuelto",
}

CATEGORY_LABELS: dict[str, str] = {
    "soporte_tecnico": "Soporte técnico / instalación",
    "normativa_auditoria": "Normativa y auditoría",
    "licencia_selfhosted": "Contratación / Licencia",
    "incidente_seguridad": "Incidente de seguridad",
    "privacidad_rgpd": "Privacidad y RGPD",
}


class SupportTicketCreate(BaseModel):
    category: Literal[
        "soporte_tecnico",
        "normativa_auditoria",
        "licencia_selfhosted",
        "incidente_seguridad",
        "privacidad_rgpd",
    ] = "soporte_tecnico"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    subject: str = Field(min_length=4, max_length=200)
    message: str = Field(min_length=10, max_length=5000)


class SupportTicketReplyOut(BaseModel):
    id: str
    author_name: str
    author_email: str
    is_admin: bool = True
    message: str
    email_delivery_mode: str = "local_simulated"
    created_at: str


class SupportTicketReplyCreate(BaseModel):
    message: str = Field(min_length=2, max_length=5000)
    status: Literal["open", "in_progress", "resolved"] | None = None


class SupportTicketStatusUpdate(BaseModel):
    status: Literal["open", "in_progress", "resolved"]


class SupportTicketOut(BaseModel):
    id: str
    tenant_id: str
    organization_name: str = ""
    user_name: str = ""
    user_email: str
    category: str
    priority: str
    subject: str
    message: str
    status: str
    email_delivery_mode: str
    replies: list[SupportTicketReplyOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime | None = None


def _parse_replies(raw: str | None) -> list[SupportTicketReplyOut]:
    if not raw:
        return []
    try:
        items = json.loads(raw)
        if not isinstance(items, list):
            return []
        result: list[SupportTicketReplyOut] = []
        for item in items:
            if isinstance(item, dict) and item.get("message"):
                result.append(
                    SupportTicketReplyOut(
                        id=str(item.get("id") or uuid.uuid4()),
                        author_name=str(item.get("author_name") or "Soporte Urraka"),
                        author_email=str(item.get("author_email") or ""),
                        is_admin=bool(item.get("is_admin", True)),
                        message=str(item.get("message")),
                        email_delivery_mode=str(item.get("email_delivery_mode") or "local_simulated"),
                        created_at=str(item.get("created_at") or datetime.now(timezone.utc).isoformat()),
                    )
                )
        return result
    except Exception:
        return []


def _serialize_ticket(
    ticket: SupportTicket,
    *,
    org_map: dict[str, str] | None = None,
    user_map: dict[str, str] | None = None,
) -> SupportTicketOut:
    org_name = (org_map or {}).get(ticket.tenant_id, "")
    user_name = (user_map or {}).get(ticket.user_id or "", "")
    return SupportTicketOut(
        id=ticket.id,
        tenant_id=ticket.tenant_id,
        organization_name=org_name,
        user_name=user_name,
        user_email=ticket.user_email,
        category=ticket.category,
        priority=ticket.priority,
        subject=ticket.subject,
        message=ticket.message,
        status=ticket.status,
        email_delivery_mode=ticket.email_delivery_mode,
        replies=_parse_replies(getattr(ticket, "replies_json", "[]")),
        created_at=ticket.created_at,
        updated_at=getattr(ticket, "updated_at", None) or ticket.created_at,
    )


def _load_ticket_lookups(db: Session, tickets: list[SupportTicket]) -> tuple[dict[str, str], dict[str, str]]:
    tenant_ids = {t.tenant_id for t in tickets if t.tenant_id}
    user_ids = {t.user_id for t in tickets if t.user_id}
    org_map: dict[str, str] = {}
    user_map: dict[str, str] = {}
    if tenant_ids:
        for t in db.scalars(select(Tenant).where(Tenant.id.in_(tenant_ids))).all():
            org_map[t.id] = t.name
    if user_ids:
        for u in db.scalars(select(User).where(User.id.in_(user_ids))).all():
            user_map[u.id] = u.full_name
    return org_map, user_map


@router.get("/info")
def support_contact_info(_user: User = Depends(get_current_user)):
    settings = get_settings()
    return {
        "support_email": settings.support_email,
        "smtp_configured": bool(settings.smtp_host.strip()),
        "sla_notice": "Soporte técnico y de cumplimiento normativo Urraka (respuesta < 24h laborables).",
    }


@router.get("/tickets", response_model=list[SupportTicketOut])
def list_tickets(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = list(
        db.scalars(
            select(SupportTicket)
            .where(SupportTicket.tenant_id == current_user.tenant_id)
            .order_by(SupportTicket.created_at.desc())
            .limit(50)
        ).all()
    )
    org_map, user_map = _load_ticket_lookups(db, rows)
    return [_serialize_ticket(r, org_map=org_map, user_map=user_map) for r in rows]


@router.post("/tickets", response_model=SupportTicketOut, status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: SupportTicketCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    cat_label = CATEGORY_LABELS.get(payload.category, payload.category)

    # Notify support desk & send confirmation to user with Urraka branded HTML template
    delivery = send_transactional_email(
        to_email=settings.support_email,
        subject=f"[Urraka Soporte · {payload.priority.upper()}] {payload.subject}",
        body_text=(
            f"Usuario: {current_user.full_name} <{current_user.email}>\n"
            f"Organización: {current_user.organization}\n"
            f"Categoría: {cat_label} | Prioridad: {payload.priority}\n\n"
            f"{payload.message}"
        ),
        html_title=f"Nueva solicitud de soporte: {payload.subject}",
        html_paragraphs=[
            f"Usuario: {current_user.full_name} ({current_user.email})\nOrganización: {current_user.organization}\nCategoría: {cat_label} · Prioridad: {payload.priority.upper()}",
            payload.message,
        ],
        category_badge="TICKET DE SOPORTE · URRAKA",
    )
    send_transactional_email(
        to_email=current_user.email,
        subject=f"Hemos recibido tu solicitud de soporte: {payload.subject}",
        body_text=(
            f"Hola {current_user.full_name},\n\n"
            f"Hemos registrado tu ticket de soporte en Urraka ({cat_label}).\n"
            f"Nuestro equipo te responderá a la mayor brevedad desde {settings.support_email}.\n"
        ),
        html_title="Hemos recibido tu solicitud de soporte",
        html_greeting=f"Hola {current_user.full_name},",
        html_paragraphs=[
            f"Tu consulta sobre «{payload.subject}» ({cat_label}) ha sido registrada correctamente en nuestro sistema de soporte.",
            f"Nuestro equipo técnico revisará el caso y te responderá desde {settings.support_email} en menos de 24 horas laborables.",
        ],
        category_badge="SOPORTE TÉCNICO · URRAKA",
    )

    now = datetime.now(timezone.utc)
    ticket = SupportTicket(
        tenant_id=current_user.tenant_id,
        user_id=current_user.id,
        user_email=current_user.email,
        category=payload.category,
        priority=payload.priority,
        subject=payload.subject.strip(),
        message=payload.message.strip(),
        status="open",
        email_delivery_mode=str(delivery["mode"]),
        replies_json="[]",
        updated_at=now,
    )
    db.add(ticket)
    db.flush()

    record_audit_log(
        db,
        action="support.ticket_created",
        resource_type="support_ticket",
        resource_id=ticket.id,
        details=f"Ticket '{ticket.subject}' ({ticket.category}, {ticket.priority})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(ticket)
    org_map, user_map = _load_ticket_lookups(db, [ticket])
    return _serialize_ticket(ticket, org_map=org_map, user_map=user_map)


# --- PLATFORM ADMIN TICKET INBOX & CORPORATE EMAIL REPLY ---


@router.get("/admin/tickets", response_model=list[SupportTicketOut])
def admin_list_tickets(
    status_filter: Literal["all", "open", "in_progress", "resolved"] = Query(default="all"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List all customer support tickets for the Urraka Platform Admin inbox."""
    require_platform_admin(current_user)
    stmt = select(SupportTicket)
    if status_filter != "all":
        stmt = stmt.where(SupportTicket.status == status_filter)
    rows = list(db.scalars(stmt.order_by(SupportTicket.created_at.desc()).limit(100)).all())

    # Sort open/in_progress ahead of resolved while preserving newest-first within each group
    status_rank = {"open": 0, "in_progress": 1, "resolved": 2}
    priority_rank = {"urgent": 0, "high": 1, "medium": 2, "low": 3}
    rows.sort(
        key=lambda r: (
            status_rank.get(r.status, 9),
            priority_rank.get(r.priority, 9),
            -(r.created_at.timestamp() if r.created_at else 0),
        )
    )
    org_map, user_map = _load_ticket_lookups(db, rows)
    return [_serialize_ticket(r, org_map=org_map, user_map=user_map) for r in rows]


@router.post("/admin/tickets/{ticket_id}/reply", response_model=SupportTicketOut)
def admin_reply_ticket(
    ticket_id: str,
    payload: SupportTicketReplyCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Reply to a support ticket from inside Urraka, dispatching a branded HTML email to the customer."""
    require_platform_admin(current_user)
    ticket = db.scalar(select(SupportTicket).where(SupportTicket.id == ticket_id))
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket de soporte no encontrado.")

    settings = get_settings()
    reply_text = payload.message.strip()
    if len(reply_text) < 2:
        raise HTTPException(status_code=422, detail="La respuesta debe contener al menos 2 caracteres.")

    new_status = payload.status or ("in_progress" if ticket.status == "open" else ticket.status)
    status_label = STATUS_LABELS.get(new_status, new_status)
    ref_code = ticket.id[:8].upper()
    org_map, user_map = _load_ticket_lookups(db, [ticket])
    recipient_name = user_map.get(ticket.user_id or "", "") or ticket.user_email.split("@")[0]

    original_excerpt = ticket.message.strip()
    if len(original_excerpt) > 480:
        original_excerpt = original_excerpt[:477] + "..."

    delivery = send_transactional_email(
        to_email=ticket.user_email,
        subject=f"[Urraka Soporte #{ref_code}] Respuesta a: {ticket.subject}",
        body_text=(
            f"Hola {recipient_name},\n\n"
            f"Nuestro equipo de soporte ha respondido a tu ticket #{ref_code} «{ticket.subject}» "
            f"(Estado actual: {status_label}).\n\n"
            f"Respuesta de {current_user.full_name} (Soporte Urraka):\n"
            f"{reply_text}\n\n"
            f"---\n"
            f"Tu consulta original:\n{original_excerpt}\n\n"
            f"Puedes revisar el historial completo dentro de Urraka > Ayuda y Soporte o escribirnos a {settings.support_email}."
        ),
        html_title=f"Respuesta a tu solicitud #{ref_code}",
        html_greeting=f"Hola {recipient_name},",
        html_paragraphs=[
            f"Hemos actualizado tu ticket «{ticket.subject}» · Estado actual: {status_label}.",
            f"Respuesta de {current_user.full_name} (Equipo Urraka):\n\n{reply_text}",
            "También puedes consultar este hilo y el estado de tu solicitud directamente desde la app en Ayuda y Soporte.",
        ],
        action_label="Abrir Urraka",
        action_url=settings.public_app_url,
        notice_title=f"Tu consulta original (#{ref_code})",
        notice_text=original_excerpt,
        category_badge="RESPUESTA DE SOPORTE · URRAKA",
    )

    now = datetime.now(timezone.utc)
    replies = [r.model_dump() for r in _parse_replies(getattr(ticket, "replies_json", "[]"))]
    replies.append(
        {
            "id": str(uuid.uuid4()),
            "author_name": current_user.full_name or "Soporte Urraka",
            "author_email": settings.support_email,
            "is_admin": True,
            "message": reply_text,
            "email_delivery_mode": str(delivery["mode"]),
            "created_at": now.isoformat(),
        }
    )
    ticket.replies_json = json.dumps(replies, ensure_ascii=False)
    ticket.status = new_status
    ticket.updated_at = now
    db.flush()

    record_audit_log(
        db,
        action="support.ticket_replied",
        resource_type="support_ticket",
        resource_id=ticket.id,
        details=f"Admin respondió ticket #{ref_code} (estado={new_status}, entrega={delivery['mode']})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(ticket)
    return _serialize_ticket(ticket, org_map=org_map, user_map=user_map)


@router.patch("/admin/tickets/{ticket_id}/status", response_model=SupportTicketOut)
def admin_update_ticket_status(
    ticket_id: str,
    payload: SupportTicketStatusUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Update the status of a support ticket from the Platform Admin inbox."""
    require_platform_admin(current_user)
    ticket = db.scalar(select(SupportTicket).where(SupportTicket.id == ticket_id))
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket de soporte no encontrado.")

    ticket.status = payload.status
    ticket.updated_at = datetime.now(timezone.utc)
    record_audit_log(
        db,
        action="support.ticket_status_updated",
        resource_type="support_ticket",
        resource_id=ticket.id,
        details=f"Estado de ticket #{ticket.id[:8].upper()} -> {payload.status}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(ticket)
    org_map, user_map = _load_ticket_lookups(db, [ticket])
    return _serialize_ticket(ticket, org_map=org_map, user_map=user_map)
