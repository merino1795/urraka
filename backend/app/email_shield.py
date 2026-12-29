"""Defensive Email Security & Anti-Phishing Analyzer (EML parser + Read-Only IMAP/TLS scanner)."""

from __future__ import annotations

import email
import imaplib
import re
from email import policy
from email.message import Message
from email.utils import parseaddr
from typing import Any
from urllib.parse import urlparse

from fastapi import HTTPException, status

from app.ai_assistant import _call_llm_if_configured
from app.crypto_utils import BLOCKED_METADATA_HOSTS
from app.large_doc_analyzer import redact_sensitive_data
from app.models import UserAIConfig

HIGH_RISK_TLDS = {".xyz", ".top", ".click", ".tk", ".ml", ".ga", ".cf", ".gq", ".zip", ".mov", ".work", ".loan", ".ru"}
URL_SHORTENERS = {"bit.ly", "tinyurl.com", "t.co", "rb.gy", "cutt.ly", "is.gd", "ow.ly", "shorturl.at"}
DANGEROUS_ATTACHMENTS = {
    ".exe", ".scr", ".bat", ".cmd", ".ps1", ".vbs", ".js", ".jse", ".hta", ".iso", ".img", ".lnk", ".msi", ".docm", ".xlsm", ".pptm", ".zip", ".rar",
}
BRAND_IMPERSONATION_WORDS = (
    "santander", "bbva", "caixabank", "sabadell", "ing", "correos", "dgt", "hacienda", "aeat",
    "seguridad social", "microsoft", "office 365", "apple", "icloud", "paypal", "amazon", "dhl", "fedex",
)
URGENCY_PATTERNS = [
    re.compile(r"\b(?:cuenta\s*(?:suspendida|bloqueada|desactivada)|acceso\s*restringido|verific[ae]\s*tu\s*identidad)\b", re.I),
    re.compile(r"\b(?:en\s*(?:menos\s*de\s*)?24\s*horas|urgente|acci[oó]n\s*inmediata|último\s*aviso|plazo\s*vence)\b", re.I),
    re.compile(r"\b(?:transferencia\s*urgente|cambio\s*de\s*iban|factura\s*pendiente|pago\s*inmediato|multa\s*pendiente)\b", re.I),
    re.compile(r"\b(?:verify\s*your\s*account|account\s*suspended|urgent\s*action\s*required|reset\s*your\s*password\s*immediately)\b", re.I),
]
URL_RE = re.compile(r"https?://[^\s<>\"')]+", re.I)
HREF_RE = re.compile(r'<a[^>]+href=["\'](https?://[^"\']+)["\'][^>]*>(.*?)</a>', re.I | re.S)


def _extract_domain(addr_header: str) -> str:
    _, email_addr = parseaddr(addr_header or "")
    if "@" in email_addr:
        return email_addr.split("@", 1)[1].strip().lower()
    return ""


def _parse_auth_results(header_val: str) -> dict[str, str]:
    text = (header_val or "").lower()
    res = {"spf": "unknown", "dkim": "unknown", "dmarc": "unknown"}
    for proto in ("spf", "dkim", "dmarc"):
        m = re.search(rf"\b{proto}\s*=\s*(pass|fail|softfail|neutral|none|temperror|permerror)", text)
        if m:
            res[proto] = m.group(1)
    return res


def _extract_body_and_attachments(msg: Message) -> tuple[str, str, list[str]]:
    plain_parts: list[str] = []
    html_parts: list[str] = []
    attachments: list[str] = []

    if msg.is_multipart():
        for part in msg.walk():
            disp = (part.get_content_disposition() or "").lower()
            fname = part.get_filename()
            if fname or disp == "attachment":
                attachments.append(fname or "adjunto_sin_nombre")
                continue
            ctype = part.get_content_type()
            try:
                payload = part.get_content()
            except Exception:
                raw = part.get_payload(decode=True) or b""
                payload = raw.decode("utf-8", errors="replace")
            if not isinstance(payload, str):
                continue
            if ctype == "text/plain":
                plain_parts.append(payload)
            elif ctype == "text/html":
                html_parts.append(payload)
    else:
        try:
            payload = msg.get_content()
        except Exception:
            raw = msg.get_payload(decode=True) or b""
            payload = raw.decode("utf-8", errors="replace")
        if isinstance(payload, str):
            if msg.get_content_type() == "text/html":
                html_parts.append(payload)
            else:
                plain_parts.append(payload)

    return "\n".join(plain_parts), "\n".join(html_parts), attachments


def analyze_email_message(
    raw_bytes: bytes | None = None,
    *,
    subject: str = "",
    sender: str = "",
    reply_to: str = "",
    headers_text: str = "",
    body_text: str = "",
    attachments: list[str] | None = None,
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Perform defensive phishing & header forensics on an email (.eml or manual fields)."""
    auth_header = ""
    return_path = ""
    html_body = ""
    attach_list = list(attachments or [])

    if raw_bytes:
        msg = email.message_from_bytes(raw_bytes, policy=policy.default)
        subject = str(msg.get("Subject") or subject or "(Sin asunto)")
        sender = str(msg.get("From") or sender or "")
        reply_to = str(msg.get("Reply-To") or reply_to or "")
        return_path = str(msg.get("Return-Path") or "")
        auth_header = " ".join(
            str(h) for h in (msg.get_all("Authentication-Results") or []) + (msg.get_all("Received-SPF") or [])
        )
        plain_b, html_b, msg_att = _extract_body_and_attachments(msg)
        body_text = plain_b or re.sub(r"<[^>]+>", " ", html_b)
        html_body = html_b
        attach_list.extend(msg_att)
    elif headers_text:
        auth_header = headers_text
        m_rp = re.search(r"(?im)^Return-Path:\s*(.+)$", headers_text)
        if m_rp:
            return_path = m_rp.group(1).strip()

    auth_status = _parse_auth_results(auth_header)
    score = 0
    indicators: list[dict[str, str]] = []
    suspicious_urls: list[str] = []

    # 1. SPF / DKIM / DMARC checks
    for proto, weight in (("spf", 22), ("dkim", 18), ("dmarc", 25)):
        st = auth_status[proto]
        if st in {"fail", "softfail", "permerror"}:
            score += weight
            indicators.append(
                {
                    "severity": "critical" if proto == "dmarc" else "high",
                    "code": f"{proto.upper()}_FAIL",
                    "detail": f"Fallo de autenticación {proto.upper()} ({st}): posible suplantación de identidad del remitente.",
                }
            )

    # 2. Sender vs Reply-To / Return-Path mismatch
    from_dom = _extract_domain(sender)
    reply_dom = _extract_domain(reply_to)
    rp_dom = _extract_domain(return_path)
    if from_dom and reply_dom and from_dom != reply_dom:
        score += 24
        indicators.append(
            {
                "severity": "high",
                "code": "REPLY_TO_MISMATCH",
                "detail": f"El dominio de respuesta ({reply_dom}) no coincide con el remitente ({from_dom}).",
            }
        )
    if from_dom and rp_dom and from_dom != rp_dom and not rp_dom.endswith(f".{from_dom}"):
        score += 12
        indicators.append(
            {
                "severity": "medium",
                "code": "RETURN_PATH_MISMATCH",
                "detail": f"Return-Path ({rp_dom}) difiere del dominio aparente del remitente ({from_dom}).",
            }
        )

    # 3. Brand display-name spoofing
    display_name, _ = parseaddr(sender)
    lower_disp = (display_name or "").lower()
    for brand in BRAND_IMPERSONATION_WORDS:
        if brand in lower_disp and from_dom and brand.replace(" ", "") not in from_dom.replace("-", ""):
            score += 25
            indicators.append(
                {
                    "severity": "critical",
                    "code": "BRAND_SPOOFING",
                    "detail": f"El nombre visible menciona '{brand.upper()}' pero el dominio real es '{from_dom}'.",
                }
            )
            break

    # 4. Suspicious URLs & HTML href mismatch
    found_urls = list(dict.fromkeys(URL_RE.findall(f"{body_text}\n{html_body}")))
    for url in found_urls[:25]:
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        reasons: list[str] = []
        if re.match(r"^\d{1,3}(?:\.\d{1,3}){3}$", host):
            score += 28
            reasons.append("URL apunta directamente a una dirección IP")
        if "xn--" in host:
            score += 25
            reasons.append("Dominio punycode/IDN (posible ataque homógrafo)")
        if host in URL_SHORTENERS:
            score += 15
            reasons.append("Enlace acortado que oculta el destino real")
        if any(host.endswith(tld) for tld in HIGH_RISK_TLDS):
            score += 15
            reasons.append("TLD frecuentemente abusado en campañas de phishing")
        if parsed.scheme == "http":
            score += 8
            reasons.append("Enlace sin cifrado HTTPS")
        if host.count(".") >= 3 and any(b.replace(" ", "") in host for b in BRAND_IMPERSONATION_WORDS):
            score += 20
            reasons.append("Subdominio engañoso imitando una marca conocida")

        if reasons:
            suspicious_urls.append(url[:220])
            indicators.append(
                {
                    "severity": "high" if score >= 20 else "medium",
                    "code": "SUSPICIOUS_URL",
                    "detail": f"Enlace sospechoso ({host}): {'; '.join(reasons)}.",
                }
            )

    if html_body:
        for href, inner in HREF_RE.findall(html_body)[:15]:
            visible = re.sub(r"<[^>]+>", "", inner).strip()
            if visible.lower().startswith(("http://", "https://")):
                vis_host = (urlparse(visible).hostname or "").lower()
                real_host = (urlparse(href).hostname or "").lower()
                if vis_host and real_host and vis_host != real_host:
                    score += 30
                    suspicious_urls.append(href[:220])
                    indicators.append(
                        {
                            "severity": "critical",
                            "code": "HREF_DECEPTION",
                            "detail": f"El texto muestra '{vis_host}' pero el enlace real redirige a '{real_host}'.",
                        }
                    )

    # 5. Dangerous attachments / double extension
    for fname in attach_list:
        low = fname.lower().strip()
        if re.search(r"\.(pdf|docx?|xlsx?|jpg|png)\.(exe|scr|js|vbs|bat|cmd|ps1|lnk)$", low):
            score += 40
            indicators.append(
                {
                    "severity": "critical",
                    "code": "DOUBLE_EXTENSION_ATTACHMENT",
                    "detail": f"Adjunto con doble extensión camuflada: '{fname}'.",
                }
            )
        elif any(low.endswith(ext) for ext in DANGEROUS_ATTACHMENTS):
            score += 22
            indicators.append(
                {
                    "severity": "high",
                    "code": "RISKY_ATTACHMENT",
                    "detail": f"Adjunto de alto riesgo ejecutable/macro/comprimido: '{fname}'.",
                }
            )

    # 6. Social engineering / urgency cues
    combined_text = f"{subject}\n{body_text}"
    urgency_hits = sum(1 for pat in URGENCY_PATTERNS if pat.search(combined_text))
    if urgency_hits >= 1:
        score += min(25, urgency_hits * 12)
        indicators.append(
            {
                "severity": "medium" if urgency_hits == 1 else "high",
                "code": "SOCIAL_ENGINEERING_URGENCY",
                "detail": f"Detectados {urgency_hits} patrón(es) de ingeniería social / urgencia artificial (phishing o fraude del CEO).",
            }
        )

    score = min(100, score)
    if score >= 55:
        verdict = "phishing"
        recommended_action = (
            "NO pulsar enlaces ni abrir adjuntos. Bloquear remitente/dominio en el gateway de correo, "
            "reportar el incidente al CSIRT/responsable de seguridad (ENS op.exp.10 / NIS2) y alertar al equipo."
        )
    elif score >= 25:
        verdict = "suspicious"
        recommended_action = (
            "Verificar por un canal alternativo (teléfono oficial o web oficial escrita manualmente) antes de "
            "responder o aportar credenciales. Revisar cabeceras SPF/DKIM/DMARC con TI."
        )
    else:
        verdict = "safe"
        recommended_action = (
            "No se detectan indicadores fuertes de phishing automático; mantener prudencia habitual ante solicitudes inusuales."
        )

    mapped_controls = ["op.exp.10", "A.6.3", "A.5.24", "RGPD-32", "NIS2-21g"]
    safe_subject, _ = redact_sensitive_data(subject)
    safe_sender, _ = redact_sensitive_data(sender)
    safe_snippet, _ = redact_sensitive_data(body_text[:400])

    # Ask Nerdix (user's connected Local/Online AI or builtin engine) for clear human explanation
    ind_lines = "\n".join(f"- [{i['severity'].upper()}] {i['code']}: {i['detail']}" for i in indicators[:8])
    prompt = (
        f"Explica en español claro (2 párrafos breves) el análisis de seguridad de este correo:\n"
        f"- Asunto (anonimizado): {safe_subject}\n"
        f"- Puntuación de riesgo: {score}/100 ({verdict.upper()})\n"
        f"- Autenticación SPF={auth_status['spf']}, DKIM={auth_status['dkim']}, DMARC={auth_status['dmarc']}\n"
        f"- Indicadores detectados:\n{ind_lines or 'Ninguno crítico'}\n"
        f"- Extracto anonimizado: {safe_snippet}\n"
        "Indica por qué es peligroso o seguro y qué debe hacer el usuario."
    )
    llm_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    if llm_text:
        explanation = f"[{provider}] {llm_text.strip()}"
    else:
        if verdict == "phishing":
            explanation = (
                f"[nerdix-compliance-engine] ALERTA DE PHISHING ({score}/100): Se han encontrado {len(indicators)} "
                f"señal(es) de alto riesgo técnico/social. Este correo presenta rasgos típicos de suplantación o robo de credenciales "
                f"y debe tratarse como incidente de seguridad conforme a ENS (op.exp.10) e ISO 27001 (A.6.3)."
            )
        elif verdict == "suspicious":
            explanation = (
                f"[nerdix-compliance-engine] CORREO SOSPECHOSO ({score}/100): Se han detectado {len(indicators)} "
                f"anomalía(s) que requieren verificación manual fuera del correo antes de confiar en su contenido."
            )
        else:
            explanation = (
                f"[nerdix-compliance-engine] RIESGO BAJO ({score}/100): No se han observado fallos graves de autenticación "
                f"ni enlaces maliciosos evidentes en el análisis automático."
            )

    return {
        "subject": safe_subject[:300] or "(Sin asunto)",
        "sender_display": safe_sender[:255],
        "reply_to": redact_sensitive_data(reply_to)[0][:255],
        "risk_score": score,
        "verdict": verdict,
        "auth_status": auth_status,
        "indicators": indicators,
        "suspicious_urls": list(dict.fromkeys(suspicious_urls))[:15],
        "nerdix_explanation": explanation,
        "recommended_action": recommended_action,
        "mapped_controls": mapped_controls,
    }


def scan_imap_mailbox_readonly(
    *,
    imap_host: str,
    imap_port: int,
    username: str,
    password: str,
    folder: str = "INBOX",
    limit: int = 10,
    user_ai_config: UserAIConfig | None = None,
) -> list[dict[str, Any]]:
    """Connect via IMAP over TLS in STRICT READ-ONLY mode and inspect recent emails for phishing."""
    host = imap_host.strip().lower()
    if not host or host in BLOCKED_METADATA_HOSTS or host.startswith("169.254."):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Servidor IMAP no permitido o inválido (protección anti-SSRF).",
        )
    if imap_port not in {993, 1993, 143}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Puerto IMAP no permitido (usa 993 para IMAP sobre SSL/TLS).",
        )

    results: list[dict[str, Any]] = []
    conn: imaplib.IMAP4_SSL | None = None
    try:
        conn = imaplib.IMAP4_SSL(host, imap_port, timeout=12)
        conn.login(username.strip(), password)
        # Strictly readonly=True: never marks as read, never deletes or alters mailbox!
        typ, _ = conn.select(folder, readonly=True)
        if typ != "OK":
            raise HTTPException(status_code=400, detail=f"No se pudo abrir la carpeta IMAP '{folder}'.")

        typ, data = conn.search(None, "ALL")
        if typ != "OK" or not data or not data[0]:
            return []

        msg_ids = data[0].split()[-max(1, min(limit, 25)) :]
        for mid in reversed(msg_ids):
            t2, msg_data = conn.fetch(mid, "(RFC822)")
            if t2 != "OK" or not msg_data:
                continue
            raw = msg_data[0][1] if isinstance(msg_data[0], tuple) else b""
            if not raw:
                continue
            analyzed = analyze_email_message(raw_bytes=raw, user_ai_config=user_ai_config)
            results.append(analyzed)
        return results
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No se pudo conectar al buzón IMAP/TLS ({type(exc).__name__}). En Gmail/Outlook recuerda usar una Contraseña de Aplicación.",
        )
    finally:
        if conn:
            try:
                conn.logout()
            except Exception:
                pass
