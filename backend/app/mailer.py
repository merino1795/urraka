"""Transactional SMTP/TLS Email Service (account verification, support tickets, security alerts)."""

from __future__ import annotations

import smtplib
from email.message import EmailMessage

from app.config import get_settings


def send_transactional_email(*, to_email: str, subject: str, body_text: str) -> dict[str, str | bool]:
    """Send email via SMTP/TLS if configured, or cleanly report simulated local delivery."""
    settings = get_settings()
    if not settings.smtp_host.strip():
        return {
            "delivered": False,
            "mode": "local_simulated",
            "message": "SMTP no configurado en este entorno (modo prueba local).",
        }

    msg = EmailMessage()
    msg["From"] = settings.smtp_from_email
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body_text)

    try:
        if settings.smtp_port == 465:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
                if settings.smtp_user:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
                if settings.smtp_use_tls:
                    smtp.starttls()
                if settings.smtp_user:
                    smtp.login(settings.smtp_user, settings.smtp_password)
                smtp.send_message(msg)
        return {"delivered": True, "mode": "smtp", "message": "Correo enviado por SMTP/TLS."}
    except Exception as exc:
        return {
            "delivered": False,
            "mode": "smtp_error",
            "message": f"No se pudo enviar vía SMTP ({type(exc).__name__}).",
        }
