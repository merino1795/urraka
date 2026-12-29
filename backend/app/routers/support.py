"""Help & Support Ticket API with SMTP notification & confirmation email."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.mailer import send_transactional_email
from app.models import SupportTicket, User
from app.security import get_client_ip, get_current_user, record_audit_log

router = APIRouter(prefix="/api/v1/support", tags=["Ayuda y Soporte"])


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


class SupportTicketOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_email: str
    category: str
    priority: str
    subject: str
    message: str
    status: str
    email_delivery_mode: str
    created_at: datetime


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
    rows = db.scalars(
        select(SupportTicket)
        .where(SupportTicket.tenant_id == current_user.tenant_id)
        .order_by(SupportTicket.created_at.desc())
        .limit(50)
    ).all()
    return [SupportTicketOut.model_validate(r) for r in rows]


@router.post("/tickets", response_model=SupportTicketOut, status_code=status.HTTP_201_CREATED)
def create_ticket(
    payload: SupportTicketCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    # Notify support desk & send confirmation to user
    delivery = send_transactional_email(
        to_email=settings.support_email,
        subject=f"[Urraka Soporte · {payload.priority.upper()}] {payload.subject}",
        body_text=(
            f"Usuario: {current_user.full_name} <{current_user.email}>\n"
            f"Organización: {current_user.organization}\n"
            f"Categoría: {payload.category} | Prioridad: {payload.priority}\n\n"
            f"{payload.message}"
        ),
    )
    send_transactional_email(
        to_email=current_user.email,
        subject=f"Hemos recibido tu solicitud de soporte: {payload.subject}",
        body_text=(
            f"Hola {current_user.full_name},\n\n"
            f"Hemos registrado tu ticket de soporte en Urraka ({payload.category}).\n"
            f"Nuestro equipo te responderá a la mayor brevedad desde {settings.support_email}.\n"
        ),
    )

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
    return SupportTicketOut.model_validate(ticket)
