"""Passive OSINT Domain Intelligence & Public Exposure Organizer for Urraka + Nerdix.

Strictly collects and organizes PUBLIC information (DNS/SPF/DMARC/CAA via DoH, RDAP registration,
TLS certificate metadata, passive HTTP security headers, security.txt, and Certificate Transparency
subdomains) with strict anti-SSRF validation (blocks private/loopback/metadata IPs).
"""

from __future__ import annotations

import ipaddress
import re
import socket
import ssl
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import HTTPException, status

from app.ai_assistant import _call_llm_if_configured
from app.models import UserAIConfig

DOMAIN_RE = re.compile(r"^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")
BLOCKED_DOMAINS = {"localhost", "localhost.localdomain", "internal", "local", "home.arpa", "intranet"}

SECURITY_HEADERS = [
    ("strict-transport-security", "HSTS (fuerza conexión cifrada HTTPS)", "high"),
    ("content-security-policy", "CSP (protege contra inyección XSS)", "medium"),
    ("x-frame-options", "X-Frame-Options (evita secuestro de clics / clickjacking)", "medium"),
    ("x-content-type-options", "X-Content-Type-Options (evita confusión de tipo MIME)", "low"),
    ("referrer-policy", "Referrer-Policy (controla qué URL se comparte al salir)", "low"),
    ("permissions-policy", "Permissions-Policy (restringe cámara, micrófono y ubicación)", "low"),
]


def normalize_and_validate_domain(raw_input: str) -> str:
    """Normalize a domain or URL and reject invalid, internal, or IP-literal targets."""
    cleaned = (raw_input or "").strip().lower()
    if not cleaned:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Introduce un dominio válido (ej. ejemplo.es).")

    if "://" in cleaned:
        parsed = urlparse(cleaned)
        cleaned = (parsed.hostname or "").lower()
    else:
        cleaned = cleaned.split("/", 1)[0].split(":", 1)[0].strip()

    cleaned = cleaned.rstrip(".")
    if cleaned.startswith("www.") and cleaned.count(".") >= 2:
        cleaned = cleaned[4:]

    # Reject raw IP literals
    try:
        ipaddress.ip_address(cleaned)
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Introduce un nombre de dominio público (ej. tuempresa.es), no una dirección IP.",
        )
    except ValueError:
        pass

    if (
        cleaned in BLOCKED_DOMAINS
        or cleaned.endswith((".local", ".internal", ".localhost", ".lan", ".corp", ".arpa"))
        or not DOMAIN_RE.match(cleaned)
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Dominio no válido o reservado para red interna. Solo se analizan dominios públicos.",
        )
    return cleaned


def _is_public_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
        return not (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        )
    except ValueError:
        return False


def _query_doh(client: httpx.Client, name: str, rtype: str) -> list[str]:
    """Query public DNS-over-HTTPS (Cloudflare with Google fallback) without extra dependencies."""
    endpoints = [
        ("https://cloudflare-dns.com/dns-query", {"name": name, "type": rtype}, {"Accept": "application/dns-json"}),
        ("https://dns.google/resolve", {"name": name, "type": rtype}, {"Accept": "application/json"}),
    ]
    for url, params, headers in endpoints:
        try:
            resp = client.get(url, params=params, headers=headers, timeout=4.5)
            if resp.status_code == 200:
                data = resp.json()
                answers = data.get("Answer") or []
                return [str(a.get("data", "")).strip().strip('"') for a in answers if a.get("data")]
        except Exception:
            continue
    return []


def _collect_dns(client: httpx.Client, domain: str) -> dict[str, Any]:
    a_records = _query_doh(client, domain, "A")
    aaaa_records = _query_doh(client, domain, "AAAA")
    mx_records = _query_doh(client, domain, "MX")
    ns_records = _query_doh(client, domain, "NS")
    txt_records = _query_doh(client, domain, "TXT")
    caa_records = _query_doh(client, domain, "CAA")
    dmarc_records = _query_doh(client, f"_dmarc.{domain}", "TXT")

    # Fallback to system resolver for A/AAAA if DoH unavailable
    if not a_records and not aaaa_records:
        try:
            infos = socket.getaddrinfo(domain, None)
            for info in infos:
                addr = info[4][0]
                if ":" in addr and addr not in aaaa_records:
                    aaaa_records.append(addr)
                elif "." in addr and addr not in a_records:
                    a_records.append(addr)
        except Exception:
            pass

    # Anti-SSRF verification on resolved IPs
    for ip in a_records + aaaa_records:
        if not _is_public_ip(ip):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bloqueado por seguridad anti-SSRF: el dominio resuelve a una dirección IP privada o local.",
            )

    spf = next((t for t in txt_records if t.lower().startswith("v=spf1")), "")
    dmarc = next((t for t in dmarc_records if t.lower().startswith("v=dmarc1")), "")

    dmarc_policy = "missing"
    if dmarc:
        m = re.search(r"\bp\s*=\s*(none|quarantine|reject)\b", dmarc, re.I)
        dmarc_policy = m.group(1).lower() if m else "present"

    mail_provider = "Personalizado / Otro"
    mx_joined = " ".join(mx_records).lower()
    if "google.com" in mx_joined or "googlemail.com" in mx_joined:
        mail_provider = "Google Workspace"
    elif "outlook.com" in mx_joined or "protection.outlook.com" in mx_joined:
        mail_provider = "Microsoft 365"
    elif "protonmail" in mx_joined:
        mail_provider = "Proton Mail"
    elif "cloudflare" in mx_joined:
        mail_provider = "Cloudflare Email Routing"
    elif not mx_records:
        mail_provider = "Sin servidor de correo (MX)"

    return {
        "a": a_records[:10],
        "aaaa": aaaa_records[:10],
        "mx": mx_records[:10],
        "ns": ns_records[:10],
        "caa": caa_records[:10],
        "txt_count": len(txt_records),
        "spf": spf,
        "dmarc": dmarc,
        "dmarc_policy": dmarc_policy,
        "mail_provider": mail_provider,
    }


def _collect_rdap(client: httpx.Client, domain: str) -> dict[str, Any]:
    """Fetch public RDAP domain registration metadata (IANA standard WHOIS replacement)."""
    result: dict[str, Any] = {
        "available": False,
        "registrar": "",
        "created_at": "",
        "expires_at": "",
        "updated_at": "",
        "statuses": [],
    }
    try:
        resp = client.get(f"https://rdap.org/domain/{domain}", timeout=5.0, follow_redirects=True)
        if resp.status_code != 200:
            return result
        data = resp.json()
        result["available"] = True
        result["statuses"] = [str(s) for s in (data.get("status") or [])][:8]

        for ev in data.get("events") or []:
            action = str(ev.get("eventAction", "")).lower()
            date_str = str(ev.get("eventDate", ""))
            if action == "registration":
                result["created_at"] = date_str
            elif action == "expiration":
                result["expires_at"] = date_str
            elif action in {"last changed", "last update of rdap database"} and not result["updated_at"]:
                result["updated_at"] = date_str

        for ent in data.get("entities") or []:
            roles = [str(r).lower() for r in (ent.get("roles") or [])]
            if "registrar" in roles:
                vcard = ent.get("vcardArray") or []
                if len(vcard) >= 2 and isinstance(vcard[1], list):
                    for item in vcard[1]:
                        if isinstance(item, list) and len(item) >= 4 and item[0] == "fn":
                            result["registrar"] = str(item[3])
                            break
                if not result["registrar"] and ent.get("handle"):
                    result["registrar"] = str(ent["handle"])
    except Exception:
        pass
    return result


def _collect_tls(domain: str) -> dict[str, Any]:
    """Passively inspect public TLS certificate on port 443."""
    info: dict[str, Any] = {
        "available": False,
        "protocol": "",
        "issuer": "",
        "subject_cn": "",
        "not_before": "",
        "not_after": "",
        "days_until_expiry": None,
        "san_count": 0,
        "san_sample": [],
        "error": "",
    }
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((domain, 443), timeout=5.0) as raw_sock:
            peer_ip = raw_sock.getpeername()[0]
            if not _is_public_ip(peer_ip):
                info["error"] = "IP privada bloqueada"
                return info
            with ctx.wrap_socket(raw_sock, server_hostname=domain) as ssock:
                cert = ssock.getpeercert() or {}
                info["available"] = True
                info["protocol"] = ssock.version() or ""

                issuer_dict = dict(x[0] for x in cert.get("issuer", ()) if x)
                subject_dict = dict(x[0] for x in cert.get("subject", ()) if x)
                info["issuer"] = issuer_dict.get("organizationName") or issuer_dict.get("commonName") or ""
                info["subject_cn"] = subject_dict.get("commonName") or ""
                info["not_before"] = str(cert.get("notBefore", ""))
                info["not_after"] = str(cert.get("notAfter", ""))

                if info["not_after"]:
                    try:
                        exp_dt = datetime.strptime(info["not_after"], "%b %d %H:%M:%S %Y %Z").replace(tzinfo=timezone.utc)
                        info["days_until_expiry"] = (exp_dt - datetime.now(timezone.utc)).days
                    except Exception:
                        pass

                sans = [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"]
                info["san_count"] = len(sans)
                info["san_sample"] = sans[:15]
    except Exception as exc:
        info["error"] = str(exc)[:180]
    return info


def _collect_http_and_security_txt(client: httpx.Client, domain: str) -> dict[str, Any]:
    """Perform a single passive HTTPS request to check security headers, server banners & security.txt."""
    result: dict[str, Any] = {
        "reachable": False,
        "final_url": "",
        "status_code": 0,
        "https_enforced": False,
        "server_banner": "",
        "powered_by": "",
        "present_headers": [],
        "missing_headers": [],
        "has_security_txt": False,
        "has_robots_txt": False,
    }
    try:
        resp = client.get(f"https://{domain}", timeout=6.0, follow_redirects=True)
        result["reachable"] = True
        result["final_url"] = str(resp.url)
        result["status_code"] = resp.status_code
        result["https_enforced"] = str(resp.url).startswith("https://")
        headers_lower = {k.lower(): v for k, v in resp.headers.items()}
        result["server_banner"] = headers_lower.get("server", "")[:120]
        result["powered_by"] = headers_lower.get("x-powered-by", "")[:120]

        for h_key, h_desc, h_sev in SECURITY_HEADERS:
            if h_key in headers_lower:
                result["present_headers"].append({"header": h_key, "description": h_desc, "value": headers_lower[h_key][:120]})
            else:
                result["missing_headers"].append({"header": h_key, "description": h_desc, "severity": h_sev})
    except Exception:
        return result

    # Passive RFC 9116 security.txt & robots.txt check
    try:
        sec_resp = client.get(f"https://{domain}/.well-known/security.txt", timeout=3.5, follow_redirects=True)
        if sec_resp.status_code == 200 and "contact:" in (sec_resp.text or "").lower():
            result["has_security_txt"] = True
    except Exception:
        pass

    try:
        rob_resp = client.get(f"https://{domain}/robots.txt", timeout=3.5, follow_redirects=True)
        if rob_resp.status_code == 200 and ("user-agent" in (rob_resp.text or "").lower() or "disallow" in (rob_resp.text or "").lower()):
            result["has_robots_txt"] = True
    except Exception:
        pass

    return result


def _collect_ct_subdomains(client: httpx.Client, domain: str) -> list[str]:
    """Query public Certificate Transparency logs (crt.sh) passively to discover public subdomains."""
    subs: set[str] = set()
    try:
        resp = client.get(
            f"https://crt.sh/?q=%25.{domain}&output=json",
            timeout=5.5,
            headers={"User-Agent": "Urraka-OSINT-Passive/2.0"},
        )
        if resp.status_code == 200:
            entries = resp.json()
            if isinstance(entries, list):
                for item in entries[:300]:
                    raw_names = str(item.get("name_value", ""))
                    for line in raw_names.splitlines():
                        host = line.strip().lower().lstrip("*.")
                        if host.endswith(f".{domain}") and host != domain and " " not in host:
                            subs.add(host)
                            if len(subs) >= 40:
                                break
                    if len(subs) >= 40:
                        break
    except Exception:
        pass
    return sorted(subs)[:40]


def evaluate_osint_posture(
    domain: str,
    dns: dict[str, Any],
    rdap: dict[str, Any],
    tls: dict[str, Any],
    http_info: dict[str, Any],
    subdomains: list[str],
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Organize raw passive OSINT observations into plain-Spanish findings, score (0-100) & Nerdix summary."""
    score = 100
    findings: list[dict[str, Any]] = []
    controls_set: set[str] = set()

    # 1. Email authentication (SPF & DMARC)
    if not dns.get("spf"):
        score -= 15
        controls_set.update(["ENS:op.com.1", "ISO:A.8.20", "NIS2:Art.21"])
        findings.append(
            {
                "severity": "high",
                "category": "Correo electrónico (Anti-suplantación)",
                "title": "Falta registro SPF en el dominio",
                "plain_explanation": "Cualquier atacante puede enviar correos falsos haciéndose pasar por tu dominio porque no has indicado qué servidores tienen permiso.",
                "recommendation": "Publica un registro TXT SPF en tu DNS (ej. v=spf1 include:_spf.tuproveedor.com ~all).",
            }
        )
    if dns.get("dmarc_policy") == "missing":
        score -= 18
        controls_set.update(["ENS:op.com.1", "ISO:A.8.20", "NIS2:Art.21"])
        findings.append(
            {
                "severity": "high",
                "category": "Correo electrónico (Anti-suplantación)",
                "title": "Falta política DMARC (_dmarc)",
                "plain_explanation": "Sin DMARC, los buzones de tus clientes no saben si deben rechazar o enviar a spam los correos falsificados que usen tu nombre.",
                "recommendation": "Crea el registro TXT _dmarc." + domain + " empezando por p=quarantine y avanzando a p=reject.",
            }
        )
    elif dns.get("dmarc_policy") == "none":
        score -= 8
        controls_set.add("ENS:op.com.1")
        findings.append(
            {
                "severity": "medium",
                "category": "Correo electrónico (Anti-suplantación)",
                "title": "DMARC en modo solo observación (p=none)",
                "plain_explanation": "Tienes DMARC activo pero con p=none solo monitoriza y no bloquea correos falsos.",
                "recommendation": "Tras revisar tus reportes legítimos, cambia DMARC de p=none a p=quarantine o p=reject.",
            }
        )

    # 2. TLS certificate
    if not tls.get("available"):
        score -= 22
        controls_set.update(["ENS:mp.com.2", "ISO:A.8.24", "RGPD:Art.32"])
        findings.append(
            {
                "severity": "critical",
                "category": "Cifrado Web (HTTPS / TLS)",
                "title": "No se detecta certificado HTTPS válido en el puerto 443",
                "plain_explanation": "El sitio web no responde con cifrado HTTPS válido o el certificado tiene errores.",
                "recommendation": "Instala y renueva automáticamente un certificado TLS válido (ej. Let's Encrypt / CA reconocida).",
            }
        )
    else:
        days = tls.get("days_until_expiry")
        if isinstance(days, int) and days < 15:
            score -= 15
            controls_set.update(["ENS:mp.com.2", "ISO:A.8.24"])
            findings.append(
                {
                    "severity": "high",
                    "category": "Cifrado Web (HTTPS / TLS)",
                    "title": f"Certificado SSL próximo a caducar ({days} días)",
                    "plain_explanation": "Si el certificado caduca, los navegadores mostrarán una alerta roja y los clientes dejarán de confiar en tu web.",
                    "recommendation": "Renueva el certificado cuanto antes y activa la renovación automática.",
                }
            )
        proto = str(tls.get("protocol", ""))
        if proto and proto not in {"TLSv1.3", "TLSv1.2"}:
            score -= 15
            controls_set.add("ENS:mp.com.2")
            findings.append(
                {
                    "severity": "high",
                    "category": "Cifrado Web (HTTPS / TLS)",
                    "title": f"Protocolo cifrado antiguo detectado ({proto})",
                    "plain_explanation": "Usar versiones antiguas de TLS expone las comunicaciones a ataques conocidos.",
                    "recommendation": "Habilita TLS 1.3 / TLS 1.2 y desactiva TLS 1.0 y 1.1.",
                }
            )

    # 3. CAA record
    if not dns.get("caa"):
        score -= 4
        findings.append(
            {
                "severity": "low",
                "category": "DNS y Certificados",
                "title": "No hay registro CAA configurado",
                "plain_explanation": "El registro CAA limita qué autoridades pueden emitir certificados SSL para tu dominio.",
                "recommendation": "Añade un registro DNS CAA autorizando únicamente a tu proveedor de certificados.",
            }
        )

    # 4. HTTP Security headers & banners
    if http_info.get("reachable"):
        missing = http_info.get("missing_headers") or []
        for m in missing:
            sev = m.get("severity", "low")
            score -= 7 if sev == "high" else (4 if sev == "medium" else 2)
            controls_set.update(["ENS:mp.s.2", "ISO:A.8.26"])
            findings.append(
                {
                    "severity": sev,
                    "category": "Protección Web (Cabeceras HTTP)",
                    "title": f"Falta cabecera de seguridad: {m['header']}",
                    "plain_explanation": f"Tu web no envía «{m['header']}» — {m['description']}.",
                    "recommendation": f"Configura la cabecera {m['header']} en tu servidor web, CDN o proxy inverso.",
                }
            )
        if http_info.get("powered_by"):
            score -= 4
            findings.append(
                {
                    "severity": "low",
                    "category": "Exposición de Tecnología",
                    "title": f"La web revela su tecnología interna (X-Powered-By: {http_info['powered_by']})",
                    "plain_explanation": "Mostrar exactamente qué software o versión usas facilita que un atacante busque fallos específicos.",
                    "recommendation": "Oculta la cabecera X-Powered-By y versiones exactas en Server.",
                }
            )
        if not http_info.get("has_security_txt"):
            findings.append(
                {
                    "severity": "low",
                    "category": "Buenas Prácticas (Divulgación Responsable)",
                    "title": "No se encontró /.well-known/security.txt",
                    "plain_explanation": "Este archivo público indica a investigadores de seguridad a qué correo avisarte si encuentran un fallo en tu web.",
                    "recommendation": "Publica un archivo /.well-known/security.txt siguiendo el estándar RFC 9116.",
                }
            )

    # 5. Exposed public subdomains hygiene
    risky_subs = [s for s in subdomains if any(k in s for k in ("dev.", "test.", "staging.", "old.", "admin.", "vpn.", "backup."))]
    if risky_subs:
        score -= 6
        controls_set.update(["ENS:op.exp.1", "NIS2:Art.21"])
        findings.append(
            {
                "severity": "medium",
                "category": "Superficie Pública (Subdominios)",
                "title": f"{len(risky_subs)} subdominio(s) sensibles visibles en registros públicos de certificados",
                "plain_explanation": (
                    f"En los registros públicos aparecen nombres como {', '.join(risky_subs[:4])}. "
                    "Conviene revisar si siguen activos o si son entornos de pruebas olvidados abiertos a internet."
                ),
                "recommendation": "Revisa tu inventario de subdominios públicos y restringe accesos de pruebas/administración detrás de VPN.",
            }
        )

    score = max(0, min(100, score))
    if score >= 85:
        grade = "Excelente"
    elif score >= 65:
        grade = "Aceptable"
    elif score >= 45:
        grade = "Mejorable"
    else:
        grade = "Riesgo Alto"

    # Deterministic Nerdix OSINT explanation (or real LLM if user connected one!)
    fallback_summary = (
        f"Análisis OSINT pasivo sobre «{domain}»: puntuación de higiene pública {score}/100 ({grade}). "
        f"Se detectaron {len(dns.get('a', []))} IP(s) pública(s), proveedor de correo «{dns.get('mail_provider')}», "
        f"certificado TLS {'activo (' + str(tls.get('protocol') or 'HTTPS') + ')' if tls.get('available') else 'no verificado'}, "
        f"{len(subdomains)} subdominio(s) en registros públicos de transparencia y {len(findings)} recomendación(es) de mejora. "
        + (
            f"Prioridad principal: {findings[0]['title']} — {findings[0]['recommendation']}"
            if findings
            else "No se detectaron debilidades evidentes en la información pública consultada."
        )
    )

    ai_prompt = (
        "Eres Nerdix, el asistente de ciberseguridad de Urraka. Resume en español sencillo y claro "
        "(para alguien no técnico, máximo 6 líneas) los resultados de este análisis OSINT 100% pasivo "
        "sobre un dominio público, indicando qué está bien y qué 2-3 mejoras son prioritarias.\n\n"
        f"Dominio: {domain}\nPuntuación: {score}/100 ({grade})\n"
        f"DNS SPF: {'Sí' if dns.get('spf') else 'No'} | DMARC: {dns.get('dmarc_policy')} | Correo: {dns.get('mail_provider')}\n"
        f"TLS: {tls.get('available')} ({tls.get('protocol')}, caduca en {tls.get('days_until_expiry')} días)\n"
        f"Subdominios públicos: {len(subdomains)}\n"
        f"Hallazgos: {[f['title'] for f in findings[:8]]}"
    )
    ai_text, provider_used = _call_llm_if_configured(ai_prompt, user_ai_config=user_ai_config)

    return {
        "domain": domain,
        "score": score,
        "grade": grade,
        "dns": dns,
        "rdap": rdap,
        "tls": tls,
        "http": http_info,
        "subdomains": subdomains,
        "findings": findings,
        "mapped_controls": sorted(controls_set),
        "nerdix_summary": ai_text or fallback_summary,
        "provider_used": provider_used or "nerdix-osint-engine",
    }


def run_passive_domain_osint(
    raw_domain: str,
    *,
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Execute full passive OSINT collection & organization for a public domain."""
    domain = normalize_and_validate_domain(raw_domain)
    with httpx.Client(headers={"User-Agent": "Urraka-OSINT-Passive/2.0"}) as client:
        dns = _collect_dns(client, domain)
        rdap = _collect_rdap(client, domain)
        tls = _collect_tls(domain)
        http_info = _collect_http_and_security_txt(client, domain)
        subdomains = _collect_ct_subdomains(client, domain)

    return evaluate_osint_posture(
        domain=domain,
        dns=dns,
        rdap=rdap,
        tls=tls,
        http_info=http_info,
        subdomains=subdomains,
        user_ai_config=user_ai_config,
    )
