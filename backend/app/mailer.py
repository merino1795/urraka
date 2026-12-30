"""Transactional SMTP/TLS Email Service with branded HTML templates (verification, password reset, support)."""

from __future__ import annotations

import html
import smtplib
from datetime import datetime, timezone
from email.message import EmailMessage

from app.config import get_settings


def render_urraka_email_html(
    *,
    title: str,
    preheader: str = "",
    greeting: str = "",
    paragraphs: list[str] | None = None,
    highlight_code: str = "",
    highlight_label: str = "",
    action_label: str = "",
    action_url: str = "",
    notice_title: str = "",
    notice_text: str = "",
    category_badge: str = "SEGURIDAD · URRAKA",
) -> str:
    """Render a clean, table-based responsive HTML email with Urraka header, logo, body and footer."""
    settings = get_settings()
    base_url = settings.public_app_url.rstrip("/")
    logo_url = f"{base_url}/brand/urraka-shield.svg"
    year = datetime.now(timezone.utc).year

    safe_title = html.escape(title)
    safe_preheader = html.escape(preheader or title)
    safe_greeting = html.escape(greeting)
    safe_badge = html.escape(category_badge)
    safe_support = html.escape(settings.support_email)

    body_blocks = []
    if safe_greeting:
        body_blocks.append(
            f'<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#E2E8F0;font-weight:600;">{safe_greeting}</p>'
        )
    for p in paragraphs or []:
        escaped = html.escape(p).replace("\n", "<br/>")
        body_blocks.append(
            f'<p style="margin:0 0 14px 0;font-size:14px;line-height:1.68;color:#CBD5E1;">{escaped}</p>'
        )

    code_block = ""
    if highlight_code:
        safe_code = html.escape(highlight_code)
        safe_code_label = html.escape(highlight_label or "Código de verificación")
        code_block = f"""
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:22px 0;">
          <tr>
            <td align="center" style="background-color:#090D14;border:1px solid #1E293B;border-radius:14px;padding:20px 16px;">
              <div style="font-family:'Courier New',monospace;font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#94A3B8;margin-bottom:8px;">
                {safe_code_label}
              </div>
              <div style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:0.26em;color:#22D3EE;">
                {safe_code}
              </div>
            </td>
          </tr>
        </table>
        """

    cta_block = ""
    if action_label and action_url:
        safe_cta_label = html.escape(action_label)
        safe_cta_url = html.escape(action_url, quote=True)
        cta_block = f"""
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0 18px 0;">
          <tr>
            <td align="center">
              <a href="{safe_cta_url}" target="_blank" rel="noopener noreferrer"
                 style="display:inline-block;background-color:#F1F5F9;color:#080B10;font-family:Inter,Segoe UI,Arial,sans-serif;font-size:14px;font-weight:700;text-decoration:none;padding:13px 28px;border-radius:12px;letter-spacing:-0.01em;">
                {safe_cta_label}
              </a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 16px 0;font-size:12px;line-height:1.55;color:#64748B;word-break:break-all;">
          Si el botón no funciona, copia y pega este enlace en tu navegador:<br/>
          <a href="{safe_cta_url}" style="color:#22D3EE;text-decoration:underline;">{safe_cta_url}</a>
        </p>
        """

    notice_block = ""
    if notice_text:
        safe_nt = html.escape(notice_title or "Aviso de seguridad")
        safe_nb = html.escape(notice_text).replace("\n", "<br/>")
        notice_block = f"""
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0 4px 0;">
          <tr>
            <td style="background-color:#0B1220;border:1px solid #1E293B;border-left:3px solid #22D3EE;border-radius:10px;padding:14px 16px;">
              <div style="font-size:12px;font-weight:700;color:#E2E8F0;margin-bottom:4px;">{safe_nt}</div>
              <div style="font-size:12px;line-height:1.6;color:#94A3B8;">{safe_nb}</div>
            </td>
          </tr>
        </table>
        """

    return f"""<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{safe_title}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#080B10;font-family:Inter,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#E2E8F0;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">{safe_preheader}</div>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#080B10;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#0F141D;border:1px solid #1E293B;border-radius:18px;overflow:hidden;">

            <!-- Corporate Header -->
            <tr>
              <td style="background:linear-gradient(180deg,#141C2A 0%,#0F141D 100%);padding:26px 32px 22px 32px;border-bottom:1px solid #1E293B;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td valign="middle" width="54" style="padding-right:14px;">
                      <img src="{logo_url}" alt="Urraka" width="46" height="54"
                           style="display:block;border:0;outline:none;text-decoration:none;font-weight:800;color:#22D3EE;font-size:16px;" />
                    </td>
                    <td valign="middle">
                      <div style="font-size:21px;font-weight:800;letter-spacing:-0.02em;color:#FFFFFF;line-height:1.1;">
                        Urraka
                      </div>
                      <div style="font-family:'Courier New',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:#22D3EE;margin-top:4px;">
                        {safe_badge}
                      </div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Main Content -->
            <tr>
              <td style="padding:30px 32px 28px 32px;">
                <h1 style="margin:0 0 18px 0;font-size:20px;line-height:1.3;font-weight:700;color:#FFFFFF;letter-spacing:-0.015em;">
                  {safe_title}
                </h1>
                {"".join(body_blocks)}
                {code_block}
                {cta_block}
                {notice_block}
              </td>
            </tr>

            <!-- Corporate Footer -->
            <tr>
              <td style="background-color:#0B0F17;padding:20px 32px;border-top:1px solid #1E293B;">
                <p style="margin:0 0 6px 0;font-size:12px;line-height:1.55;color:#94A3B8;">
                  <strong style="color:#CBD5E1;">Urraka</strong> · Plataforma SaaS de Cumplimiento y Auditoría (ENS · ISO 27001 · RGPD · NIS2)
                </p>
                <p style="margin:0 0 6px 0;font-size:11px;line-height:1.55;color:#64748B;">
                  Este es un mensaje automático de seguridad. Nunca te pediremos tu contraseña por correo ni por teléfono.
                  ¿Necesitas ayuda? Escríbenos a <a href="mailto:{safe_support}" style="color:#22D3EE;text-decoration:none;">{safe_support}</a>.
                </p>
                <p style="margin:0;font-family:'Courier New',monospace;font-size:10px;color:#475569;">
                  © {year} Urraka · Arquitectura Zero-Trust · Protección de datos RGPD / LOPDGDD
                </p>
              </td>
            </tr>

          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""


def send_transactional_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str = "",
    html_title: str = "",
    html_greeting: str = "",
    html_paragraphs: list[str] | None = None,
    highlight_code: str = "",
    highlight_label: str = "",
    action_label: str = "",
    action_url: str = "",
    notice_title: str = "",
    notice_text: str = "",
    category_badge: str = "SEGURIDAD · URRAKA",
) -> dict[str, str | bool]:
    """Send multipart plain+HTML email via SMTP/TLS if configured, or cleanly report simulated local delivery."""
    settings = get_settings()
    rendered_html = body_html or render_urraka_email_html(
        title=html_title or subject,
        preheader=subject,
        greeting=html_greeting,
        paragraphs=html_paragraphs if html_paragraphs is not None else [p for p in body_text.split("\n\n") if p.strip()],
        highlight_code=highlight_code,
        highlight_label=highlight_label,
        action_label=action_label,
        action_url=action_url,
        notice_title=notice_title,
        notice_text=notice_text,
        category_badge=category_badge,
    )

    if not settings.smtp_host.strip():
        return {
            "delivered": False,
            "mode": "local_simulated",
            "message": "SMTP no configurado en este entorno (modo prueba local).",
            "has_html": True,
        }

    msg = EmailMessage()
    msg["From"] = settings.smtp_from_email
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body_text)
    msg.add_alternative(rendered_html, subtype="html")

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
        return {"delivered": True, "mode": "smtp", "message": "Correo enviado por SMTP/TLS.", "has_html": True}
    except Exception as exc:
        return {
            "delivered": False,
            "mode": "smtp_error",
            "message": f"No se pudo enviar vía SMTP ({type(exc).__name__}).",
            "has_html": True,
        }
