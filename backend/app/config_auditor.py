"""Defensive Server & Configuration File Security Auditor (Hardening Checker) for Urraka + Nerdix.

Detects insecure settings across SSH (sshd_config), Nginx, Apache, Docker/Docker Compose,
Kubernetes YAML, Databases (PostgreSQL, MySQL, Redis), and App/.env configs.
Always redacts hardcoded secrets/passwords in reported snippets.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any

from app.ai_assistant import _call_llm_if_configured
from app.large_doc_analyzer import redact_sensitive_data
from app.models import UserAIConfig


@dataclass(frozen=True)
class ConfigRule:
    id: str
    config_types: tuple[str, ...]  # ("all",) or specific detected types
    severity: str  # critical | high | medium | low
    category: str
    title: str
    pattern: re.Pattern[str]
    plain_risk: str
    secure_fix: str
    controls: tuple[str, ...]


RULES: list[ConfigRule] = [
    # --- SSH (sshd_config) ---
    ConfigRule(
        id="SSH-001",
        config_types=("ssh", "generic"),
        severity="critical",
        category="SSH (Acceso Remoto)",
        title="Acceso directo como root habilitado (PermitRootLogin yes)",
        pattern=re.compile(r"^\s*PermitRootLogin\s+(?:yes|without-password)\b", re.I),
        plain_risk="Permite ataques de fuerza bruta directos contra el superusuario root del servidor.",
        secure_fix="PermitRootLogin no",
        controls=("ENS:op.acc.5", "ISO:A.5.15", "NIS2:Art.21"),
    ),
    ConfigRule(
        id="SSH-002",
        config_types=("ssh", "generic"),
        severity="high",
        category="SSH (Acceso Remoto)",
        title="Acceso SSH por contraseña habilitado (PasswordAuthentication yes)",
        pattern=re.compile(r"^\s*PasswordAuthentication\s+yes\b", re.I),
        plain_risk="Permite adivinar o robar contraseñas por fuerza bruta; es mucho más seguro exigir llaves criptográficas SSH.",
        secure_fix="PasswordAuthentication no\nPubkeyAuthentication yes",
        controls=("ENS:op.acc.5", "ISO:A.8.5"),
    ),
    ConfigRule(
        id="SSH-003",
        config_types=("ssh", "generic"),
        severity="critical",
        category="SSH (Acceso Remoto)",
        title="Contraseñas vacías permitidas en SSH (PermitEmptyPasswords yes)",
        pattern=re.compile(r"^\s*PermitEmptyPasswords\s+yes\b", re.I),
        plain_risk="Cualquier cuenta sin contraseña podría entrar al servidor sin autenticación.",
        secure_fix="PermitEmptyPasswords no",
        controls=("ENS:op.acc.5", "ISO:A.8.5"),
    ),
    ConfigRule(
        id="SSH-004",
        config_types=("ssh", "generic"),
        severity="medium",
        category="SSH (Acceso Remoto)",
        title="Reenvío gráfico X11 habilitado (X11Forwarding yes)",
        pattern=re.compile(r"^\s*X11Forwarding\s+yes\b", re.I),
        plain_risk="Amplía la superficie de ataque en servidores que no necesitan entorno gráfico remoto.",
        secure_fix="X11Forwarding no",
        controls=("ENS:mp.eq.1", "ISO:A.8.9"),
    ),
    ConfigRule(
        id="SSH-005",
        config_types=("ssh", "generic"),
        severity="critical",
        category="SSH (Acceso Remoto)",
        title="Protocolo SSHv1 obsoleto detectado",
        pattern=re.compile(r"^\s*Protocol\s+.*1\b", re.I),
        plain_risk="SSH versión 1 tiene fallos criptográficos graves y está totalmente obsoleto.",
        secure_fix="Protocol 2",
        controls=("ENS:mp.com.2", "ISO:A.8.24"),
    ),
    # --- Nginx & Apache Web Servers ---
    ConfigRule(
        id="WEB-001",
        config_types=("nginx", "apache", "generic"),
        severity="critical",
        category="Cifrado Web (TLS/SSL)",
        title="Protocolos TLS/SSL antiguos e inseguros habilitados (SSLv3 / TLS 1.0 / TLS 1.1)",
        pattern=re.compile(r"^\s*(?:ssl_protocols|SSLProtocol)\b.*\b(?:SSLv[23]|TLSv1(?:\.0|\.1)?)\b(?!\.\d)", re.I),
        plain_risk="Las versiones SSLv3, TLS 1.0 y TLS 1.1 son vulnerables a ataques de descifrado de tráfico.",
        secure_fix="ssl_protocols TLSv1.2 TLSv1.3;  # (En Apache: SSLProtocol -all +TLSv1.2 +TLSv1.3)",
        controls=("ENS:mp.com.2", "ISO:A.8.24", "RGPD:Art.32"),
    ),
    ConfigRule(
        id="WEB-002",
        config_types=("nginx", "generic"),
        severity="low",
        category="Servidor Web Nginx",
        title="Versión de Nginx visible públicamente (server_tokens on)",
        pattern=re.compile(r"^\s*server_tokens\s+on\b", re.I),
        plain_risk="Muestra la versión exacta de Nginx en errores y cabeceras, facilitando buscar fallos conocidos.",
        secure_fix="server_tokens off;",
        controls=("ENS:op.exp.3", "ISO:A.8.9"),
    ),
    ConfigRule(
        id="WEB-003",
        config_types=("nginx", "apache", "generic"),
        severity="high",
        category="Servidor Web",
        title="Listado público de carpetas activado (autoindex on / Options +Indexes)",
        pattern=re.compile(r"^\s*(?:autoindex\s+on\b|Options\s+[^\n#]*\+?Indexes\b)", re.I),
        plain_risk="Cualquier visitante puede navegar por los archivos internos y copias de seguridad de la carpeta web.",
        secure_fix="autoindex off;  # (En Apache: Options -Indexes)",
        controls=("ENS:mp.s.2", "ISO:A.8.9", "RGPD:Art.32"),
    ),
    ConfigRule(
        id="WEB-004",
        config_types=("apache", "generic"),
        severity="low",
        category="Servidor Web Apache",
        title="Apache expone información del sistema (ServerTokens Full/OS o ServerSignature On)",
        pattern=re.compile(r"^\s*(?:ServerTokens\s+(?:Full|OS|Minor|Minimal)|ServerSignature\s+On)\b", re.I),
        plain_risk="Revela el sistema operativo y módulos instalados a posibles atacantes.",
        secure_fix="ServerTokens Prod\nServerSignature Off",
        controls=("ENS:op.exp.3", "ISO:A.8.9"),
    ),
    ConfigRule(
        id="WEB-005",
        config_types=("apache", "generic"),
        severity="medium",
        category="Servidor Web Apache",
        title="Método HTTP TRACE habilitado (TraceEnable On)",
        pattern=re.compile(r"^\s*TraceEnable\s+On\b", re.I),
        plain_risk="Facilita ataques de tipo Cross-Site Tracing (XST) y filtración de cabeceras.",
        secure_fix="TraceEnable Off",
        controls=("ENS:mp.s.2", "ISO:A.8.26"),
    ),
    # --- Docker / Compose / Kubernetes ---
    ConfigRule(
        id="CTR-001",
        config_types=("docker", "compose", "k8s", "generic"),
        severity="critical",
        category="Contenedores (Docker / Kubernetes)",
        title="Contenedor en modo privilegiado (privileged: true)",
        pattern=re.compile(r"^\s*privileged\s*:\s*true\b", re.I),
        plain_risk="Da al contenedor acceso casi total al servidor anfitrión; si comprometen la app pueden tomar todo el servidor.",
        secure_fix="privileged: false\nsecurityContext:\n  allowPrivilegeEscalation: false",
        controls=("ENS:op.exp.3", "ISO:A.8.9", "NIS2:Art.21"),
    ),
    ConfigRule(
        id="CTR-002",
        config_types=("docker", "compose", "k8s", "generic"),
        severity="critical",
        category="Contenedores (Docker)",
        title="Socket de Docker montado dentro del contenedor (/var/run/docker.sock)",
        pattern=re.compile(r"/var/run/docker\.sock", re.I),
        plain_risk="Montar docker.sock equivale a dar permisos de administrador total (root) sobre la máquina anfitriona.",
        secure_fix="Elimina el volumen /var/run/docker.sock o usa un proxy de API Docker de solo lectura muy restringido.",
        controls=("ENS:op.acc.5", "ISO:A.8.2"),
    ),
    ConfigRule(
        id="CTR-003",
        config_types=("docker", "compose", "k8s", "generic"),
        severity="high",
        category="Contenedores (Docker / Kubernetes)",
        title="Ejecución como usuario root (USER root / runAsUser: 0)",
        pattern=re.compile(r"^\s*(?:USER\s+(?:root|0)\b|runAsUser\s*:\s*0\b|runAsNonRoot\s*:\s*false\b)", re.I),
        plain_risk="Si ocurre un fallo en la aplicación, el atacante obtiene privilegios de administrador dentro del contenedor.",
        secure_fix="USER appuser  # (En Kubernetes: runAsNonRoot: true, runAsUser: 10001)",
        controls=("ENS:op.acc.5", "ISO:A.8.2"),
    ),
    ConfigRule(
        id="CTR-004",
        config_types=("docker", "compose", "k8s", "generic"),
        severity="medium",
        category="Contenedores (Docker)",
        title="Imagen sin versión fija (:latest)",
        pattern=re.compile(r"^\s*(?:FROM|image\s*:)\s*[^\s#]+:latest\b", re.I),
        plain_risk="Usar ':latest' provoca cambios inesperados y dificulta controlar qué parches de seguridad hay en producción.",
        secure_fix="Fija siempre una versión exacta (ej. python:3.11.9-slim o node:20.18-alpine).",
        controls=("ENS:op.exp.4", "ISO:A.8.8"),
    ),
    ConfigRule(
        id="CTR-005",
        config_types=("compose", "k8s", "generic"),
        severity="high",
        category="Contenedores (Red)",
        title="Red del anfitrión expuesta al contenedor (network_mode: host / hostNetwork: true)",
        pattern=re.compile(r"^\s*(?:network_mode\s*:\s*[\"']?host[\"']?|hostNetwork\s*:\s*true|hostPID\s*:\s*true)\b", re.I),
        plain_risk="Rompe el aislamiento de red del contenedor y expone servicios internos del servidor anfitrión.",
        secure_fix="Usa redes puente (bridge) aisladas y publica únicamente el puerto estrictamente necesario.",
        controls=("ENS:mp.com.1", "ISO:A.8.20"),
    ),
    # --- Databases (PostgreSQL, MySQL, Redis) ---
    ConfigRule(
        id="DB-001",
        config_types=("database", "compose", "generic"),
        severity="critical",
        category="Base de Datos",
        title="Base de datos expuesta a todas las interfaces (0.0.0.0 / '*')",
        pattern=re.compile(
            r"(?:^\s*(?:bind-address|bind|listen_addresses)\s*[:=]?\s*[\"']?(?:0\.0\.0\.0|\*)[\"']?|"
            r"[\"']?0\.0\.0\.0:(?:3306|5432|6379|27017):)",
            re.I,
        ),
        plain_risk="Escuchar en todas las interfaces puede dejar la base de datos accesible desde Internet si falla el firewall.",
        secure_fix="listen_addresses = 'localhost'  # o la IP privada exacta de tu VLAN (127.0.0.1)",
        controls=("ENS:mp.com.1", "ISO:A.8.20", "RGPD:Art.32"),
    ),
    ConfigRule(
        id="DB-002",
        config_types=("database", "generic"),
        severity="critical",
        category="Base de Datos",
        title="Autenticación desactivada o modo 'trust' / 'skip-grant-tables' / 'protected-mode no'",
        pattern=re.compile(
            r"(?:^\s*skip-grant-tables\b|^\s*protected-mode\s+no\b|^\s*host(?:ssl)?\s+\S+\s+\S+\s+\S+\s+trust\b)",
            re.I,
        ),
        plain_risk="Permite conectarse y leer o borrar toda la base de datos sin introducir contraseña.",
        secure_fix="Activa autenticación estricta (scram-sha-256 en PostgreSQL, protected-mode yes + requirepass en Redis, elimina skip-grant-tables).",
        controls=("ENS:op.acc.5", "ISO:A.8.5", "RGPD:Art.32"),
    ),
    ConfigRule(
        id="DB-003",
        config_types=("database", "generic"),
        severity="high",
        category="Base de Datos",
        title="Cifrado SSL/TLS desactivado en base de datos (ssl = off)",
        pattern=re.compile(r"^\s*ssl\s*=\s*(?:off|false|0)\b", re.I),
        plain_risk="Las consultas y datos personales viajan sin cifrar por la red interna.",
        secure_fix="ssl = on",
        controls=("ENS:mp.com.2", "ISO:A.8.24", "RGPD:Art.32"),
    ),
    # --- App / .env / Web Config ---
    ConfigRule(
        id="APP-001",
        config_types=("env", "app", "compose", "generic"),
        severity="high",
        category="Aplicación (.env / Producción)",
        title="Modo depuración activo (DEBUG=True / APP_DEBUG=true)",
        pattern=re.compile(r"^\s*(?:APP_)?DEBUG\s*[:=]\s*[\"']?(?:true|1|yes)[\"']?\b", re.I),
        plain_risk="En producción muestra trazas de error detalladas, rutas del servidor e incluso variables secretas a cualquier usuario.",
        secure_fix="DEBUG=false\nAPP_ENV=production",
        controls=("ENS:op.exp.3", "ISO:A.8.9"),
    ),
    ConfigRule(
        id="APP-002",
        config_types=("env", "app", "nginx", "generic"),
        severity="high",
        category="Seguridad Web (CORS / Hosts)",
        title="Comodín abierto '*' en CORS o ALLOWED_HOSTS",
        pattern=re.compile(
            r"(?:CORS_ORIGINS\s*[:=]\s*[\"']?\*[\"']?|Access-Control-Allow-Origin\s+[\"']?\*[\"']?|"
            r"ALLOWED_HOSTS\s*=\s*\[\s*[\"']\*[\"']\s*\])",
            re.I,
        ),
        plain_risk="Permite que cualquier web externa haga peticiones a tu API o abuse de la cabecera Host.",
        secure_fix="Restringe CORS_ORIGINS y ALLOWED_HOSTS únicamente a tu dominio oficial (ej. https://app.tuempresa.es).",
        controls=("ENS:mp.s.2", "ISO:A.8.26"),
    ),
    ConfigRule(
        id="APP-003",
        config_types=("env", "app", "generic"),
        severity="high",
        category="Criptografía / Certificados",
        title="Verificación de certificados SSL desactivada (verify=False / NODE_TLS_REJECT_UNAUTHORIZED=0)",
        pattern=re.compile(
            r"(?:NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*[\"']?0[\"']?|verify\s*=\s*False\b|SSL_VERIFY\s*[:=]\s*(?:false|0))",
            re.I,
        ),
        plain_risk="Permite ataques de intermediario (Man-in-the-Middle) aceptando certificados falsificados.",
        secure_fix="Elimina NODE_TLS_REJECT_UNAUTHORIZED=0 y mantén verify=True en todas las llamadas HTTPS.",
        controls=("ENS:mp.com.2", "ISO:A.8.24"),
    ),
    ConfigRule(
        id="APP-004",
        config_types=("env", "app", "compose", "database", "generic"),
        severity="critical",
        category="Secretos y Contraseñas Hardcodeadas",
        title="Clave o contraseña escrita en texto plano o débil en archivo de configuración",
        pattern=re.compile(
            r"^\s*[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET_KEY|API_KEY|JWT_SECRET|DB_PASS|ACCESS_KEY|TOKEN)\s*[:=]\s*"
            r"[\"']?(?!\s*$|\$\{|<\w+>|\[SECRET_REDACTED\]|change[-_]?me\b)([^\s#\"']{4,})[\"']?",
            re.I,
        ),
        plain_risk="Guardar contraseñas o claves API directamente en archivos de configuración provoca robos de cuentas si el archivo se filtra o se sube a Git.",
        secure_fix="Inyecta secretos mediante variables de entorno del servidor o un gestor de secretos (Vault / Render Env / Secrets Manager) y nunca los subas a Git.",
        controls=("ENS:op.acc.5", "ISO:A.8.5", "RGPD:Art.32", "NIS2:Art.21"),
    ),
]


def detect_config_type(filename: str, content: str) -> str:
    fn = (filename or "").lower()
    low = content.lower()
    if "sshd" in fn or "permitrootlogin" in low or "passwordauthentication" in low:
        return "ssh"
    if "nginx" in fn or "server_tokens" in low or "ssl_protocols" in low:
        return "nginx"
    if "apache" in fn or "httpd" in fn or ".htaccess" in fn or "servertokens" in low:
        return "apache"
    if "dockerfile" in fn or re.search(r"^\s*FROM\s+\S+", content, re.M):
        return "docker"
    if "compose" in fn or ("services:" in low and ("image:" in low or "ports:" in low)):
        return "compose"
    if "apiversion:" in low and "kind:" in low:
        return "k8s"
    if any(k in fn for k in ("pg_hba", "postgresql", "my.cnf", "redis")) or any(
        k in low for k in ("listen_addresses", "skip-grant-tables", "protected-mode", "bind-address")
    ):
        return "database"
    if fn.endswith(".env") or ".env" in fn or "debug=" in low or "secret_key=" in low:
        return "env"
    return "generic"


def audit_server_config(
    *,
    filename: str,
    content: str,
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Scan a server or application config file for insecure settings and generate plain-Spanish fixes."""
    detected_type = detect_config_type(filename, content)
    lines = content.splitlines()
    findings: list[dict[str, Any]] = []
    controls_set: set[str] = set()
    seen_rule_lines: set[tuple[str, int]] = set()
    secrets_redacted = 0

    for line_no, raw_line in enumerate(lines, start=1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith(("#", "//", ";")):
            continue
        for rule in RULES:
            if detected_type not in rule.config_types and "generic" not in rule.config_types:
                continue
            if rule.pattern.search(raw_line):
                key = (rule.id, line_no)
                if key in seen_rule_lines:
                    continue
                seen_rule_lines.add(key)

                # Always redact any sensitive value before returning preview
                safe_line, red_count = redact_sensitive_data(stripped)
                if "__URRAKA_REDACTED_SECRET__" in safe_line:
                    safe_line = safe_line.replace("__URRAKA_REDACTED_SECRET__", "[SECRET_REDACTED]")
                    red_count = max(red_count, 1)
                if rule.id == "APP-004" and red_count == 0:
                    safe_line = re.sub(r"([:=]\s*)([^\s#]+)", r"\1[SECRET_REDACTED]", stripped, count=1)
                    red_count = 1
                secrets_redacted += red_count

                controls_set.update(rule.controls)
                findings.append(
                    {
                        "rule_id": rule.id,
                        "line": line_no,
                        "severity": rule.severity,
                        "category": rule.category,
                        "title": rule.title,
                        "line_preview": safe_line[:180],
                        "plain_risk": rule.plain_risk,
                        "secure_fix": rule.secure_fix,
                        "mapped_controls": list(rule.controls),
                    }
                )

    # Extra structural check for Dockerfile missing non-root USER
    if detected_type == "docker" and not re.search(r"^\s*USER\s+(?!root\b|0\b)\S+", content, re.I | re.M):
        controls_set.update(["ENS:op.acc.5", "ISO:A.8.2"])
        findings.append(
            {
                "rule_id": "CTR-006",
                "line": len(lines),
                "severity": "high",
                "category": "Contenedores (Docker)",
                "title": "El Dockerfile no define un usuario sin privilegios (USER no-root)",
                "line_preview": "(Ausencia de instrucción USER no-root en todo el Dockerfile)",
                "plain_risk": "Por defecto Docker ejecuta el proceso como administrador (root) si no declaras un usuario sin privilegios.",
                "secure_fix": "RUN adduser --disabled-password appuser\nUSER appuser",
                "mapped_controls": ["ENS:op.acc.5", "ISO:A.8.2"],
            }
        )

    sev_penalty = {"critical": 22, "high": 14, "medium": 8, "low": 4}
    score = 100
    for f in findings:
        score -= sev_penalty.get(f["severity"], 5)
    score = max(0, min(100, score))

    if score >= 85:
        grade = "Segura"
    elif score >= 65:
        grade = "Aceptable"
    elif score >= 40:
        grade = "Mejorable"
    else:
        grade = "Crítica"

    crit_count = sum(1 for f in findings if f["severity"] == "critical")
    high_count = sum(1 for f in findings if f["severity"] == "high")

    fallback_summary = (
        f"Auditoría de configuración «{filename or 'config'}» (tipo detectado: {detected_type.upper()}): "
        f"puntuación {score}/100 ({grade}). Se revisaron {len(lines)} líneas y se detectaron {len(findings)} "
        f"configuración(es) insegura(s) ({crit_count} críticas, {high_count} altas)."
        + (
            f" Prioridad #1 (línea {findings[0]['line']}): {findings[0]['title']}."
            if findings
            else " ¡Enhorabuena! No se detectaron configuraciones inseguras conocidas en este archivo."
        )
    )

    ai_prompt = (
        "Eres Nerdix, asistente defensivo de ciberseguridad de Urraka. Resume en español muy sencillo "
        "(máximo 5 líneas) los riesgos encontrados en este archivo de configuración de servidor y "
        "los primeros cambios concretos que debe aplicar el responsable técnico.\n\n"
        f"Archivo: {filename} (tipo: {detected_type})\nPuntuación: {score}/100 ({grade})\n"
        f"Hallazgos: {[f['title'] for f in findings[:10]]}"
    )
    ai_text, provider_used = _call_llm_if_configured(ai_prompt, user_ai_config=user_ai_config)

    return {
        "filename": filename or "configuracion.conf",
        "detected_type": detected_type,
        "lines_scanned": len(lines),
        "score": score,
        "grade": grade,
        "findings_count": len(findings),
        "critical_count": crit_count,
        "high_count": high_count,
        "secrets_redacted_count": secrets_redacted,
        "findings": findings,
        "mapped_controls": sorted(controls_set),
        "nerdix_summary": ai_text or fallback_summary,
        "provider_used": provider_used or "nerdix-hardening-engine",
    }


def audit_config_bundle(
    *,
    server_name: str,
    os_info: str,
    files: list[dict[str, str]],
    secrets_scrubbed_locally: int = 0,
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Audit a multi-file server configuration snapshot (from Local Agent or 1-command collector script)."""
    file_reports: list[dict[str, Any]] = []
    all_findings: list[dict[str, Any]] = []
    controls_set: set[str] = set()
    total_lines = 0
    total_secrets = max(0, int(secrets_scrubbed_locally))

    for item in files[:50]:
        fname = str(item.get("filename") or "config.conf")[:180]
        content = str(item.get("content") or "")[:200000]
        if not content.strip():
            continue
        rep = audit_server_config(filename=fname, content=content, user_ai_config=None)
        total_lines += rep["lines_scanned"]
        total_secrets += rep["secrets_redacted_count"]
        controls_set.update(rep["mapped_controls"])
        file_reports.append(
            {
                "filename": rep["filename"],
                "detected_type": rep["detected_type"],
                "lines_scanned": rep["lines_scanned"],
                "score": rep["score"],
                "grade": rep["grade"],
                "findings_count": rep["findings_count"],
                "critical_count": rep["critical_count"],
                "high_count": rep["high_count"],
            }
        )
        for f in rep["findings"]:
            all_findings.append({**f, "filename": rep["filename"]})

    sev_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    all_findings.sort(key=lambda x: (sev_rank.get(x["severity"], 9), x["filename"], x["line"]))

    crit_count = sum(1 for f in all_findings if f["severity"] == "critical")
    high_count = sum(1 for f in all_findings if f["severity"] == "high")

    if file_reports:
        avg_score = round(sum(r["score"] for r in file_reports) / len(file_reports))
        # Apply extra penalty if server has multiple critical issues across files
        score = max(0, min(100, avg_score - min(25, crit_count * 4)))
    else:
        score = 100

    if score >= 85:
        grade = "Segura"
    elif score >= 65:
        grade = "Aceptable"
    elif score >= 40:
        grade = "Mejorable"
    else:
        grade = "Crítica"

    fallback_summary = (
        f"Auditoría automática del servidor «{server_name}» ({os_info or 'SO no especificado'}): "
        f"se revisaron {len(file_reports)} archivo(s) de configuración ({total_lines} líneas) con puntuación global "
        f"{score}/100 ({grade}). Detectados {len(all_findings)} fallos ({crit_count} críticos, {high_count} altos). "
        + (
            f"Prioridad principal en «{all_findings[0]['filename']}» línea {all_findings[0]['line']}: {all_findings[0]['title']}."
            if all_findings
            else "No se encontraron configuraciones inseguras en los archivos recopilados."
        )
    )

    top_items = [f"{x['filename']}: {x['title']}" for x in all_findings[:10]]
    ai_prompt = (
        "Eres Nerdix, asistente defensivo de ciberseguridad de Urraka. Resume en español claro y práctico "
        "(máximo 6 líneas) la revisión automática de configuraciones de este servidor y el orden de corrección.\n\n"
        f"Servidor: {server_name} ({os_info})\nArchivos revisados: {len(file_reports)} | Nota global: {score}/100 ({grade})\n"
        f"Top hallazgos: {top_items}"
    )
    ai_text, provider_used = _call_llm_if_configured(ai_prompt, user_ai_config=user_ai_config)

    return {
        "server_name": server_name,
        "os_info": os_info,
        "files_scanned": len(file_reports),
        "lines_scanned": total_lines,
        "score": score,
        "grade": grade,
        "findings_count": len(all_findings),
        "critical_count": crit_count,
        "high_count": high_count,
        "secrets_redacted_count": total_secrets,
        "file_summaries": file_reports,
        "findings": all_findings[:120],
        "mapped_controls": sorted(controls_set),
        "nerdix_summary": ai_text or fallback_summary,
        "provider_used": provider_used or "nerdix-hardening-engine",
    }


def build_collector_script(platform_name: str) -> tuple[str, str]:
    """Generate a transparent, read-only 1-click collector script (Linux Bash or Windows .bat double-click)."""
    if platform_name == "windows":
        script = r"""@echo off
chcp 65001 >nul
setlocal
title Urraka - Recolector Seguro de Configuraciones (Solo Lectura)

set "URRAKA_SCAN_DIR=%~1"
set "URRAKA_INTERACTIVE=0"
if "%URRAKA_SCAN_DIR%"=="" (
  set "URRAKA_INTERACTIVE=1"
  echo.
  echo ======================================================================
  echo   Urraka - Recolector Seguro de Configuraciones ^(100%% Solo Lectura^)
  echo   Censura automaticamente contraseñas y claves en tu propio equipo.
  echo ======================================================================
  echo.
  set /p "URRAKA_SCAN_DIR=Carpeta a revisar [pulsa Enter para la carpeta actual]: "
)
if "%URRAKA_SCAN_DIR%"=="" set "URRAKA_SCAN_DIR=%CD%"
set "URRAKA_OUT_FILE=%~dp0urraka_server_snapshot.json"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = [System.IO.File]::ReadAllText('%~f0', [System.Text.Encoding]::UTF8); $marker = '#__URRAKA_' + 'PS_START__'; $idx = $raw.LastIndexOf($marker); Invoke-Expression $raw.Substring($idx)"

if "%URRAKA_INTERACTIVE%"=="1" (
  echo.
  pause
)
exit /b %ERRORLEVEL%

#__URRAKA_PS_START__
$ErrorActionPreference = "SilentlyContinue"
$scanArg = $env:URRAKA_SCAN_DIR
$outputFile = $env:URRAKA_OUT_FILE
if (-not $scanArg) { $scanArg = "." }
if (-not $outputFile) { $outputFile = "urraka_server_snapshot.json" }

$resolved = Resolve-Path -LiteralPath $scanArg -ErrorAction SilentlyContinue
if (-not $resolved) {
    Write-Host "ERROR: No se encontro la carpeta '$scanArg'." -ForegroundColor Red
    exit 1
}
$targetDir = $resolved.Path

$knownNames = @("sshd_config","nginx.conf","apache2.conf","httpd.conf",".htaccess","dockerfile","postgresql.conf","pg_hba.conf","my.cnf","redis.conf","settings.py","application.yml","application.yaml")
$skipPattern = "\\(\.git|node_modules|\.venv|venv|__pycache__|dist|build)\\"
$secretRegex = '(?i)^(\s*[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET_KEY|API_KEY|JWT_SECRET|DB_PASS|ACCESS_KEY|TOKEN)\s*[:=]\s*["'']?)(?!\s*$|\$\{|<\w+>|change[-_]?me\b|example\b)([^\s#"'' ]{4,})(["'']?)'

$collected = @()
$scrubbed = 0

Get-ChildItem -LiteralPath $targetDir -Recurse -File | ForEach-Object {
    if ($collected.Count -ge 40) { return }
    if ($_.FullName -match $skipPattern) { return }
    if ($_.Length -eq 0 -or $_.Length -gt 262144) { return }
    $low = $_.Name.ToLower()
    $match = ($knownNames -contains $low) -or $low.StartsWith(".env") -or $low.EndsWith(".env") -or $low.StartsWith("docker-compose") -or $low.EndsWith(".conf") -or $low.EndsWith(".cnf")
    if (-not $match) { return }

    $lines = Get-Content -LiteralPath $_.FullName -Encoding UTF8
    $cleanLines = @()
    foreach ($ln in $lines) {
        if ($ln -match $secretRegex) {
            $scrubbed++
            $cleanLines += [regex]::Replace($ln, $secretRegex, '${1}__URRAKA_REDACTED_SECRET__${3}')
        } else {
            $cleanLines += $ln
        }
    }
    $rel = $_.FullName.Substring($targetDir.Length).TrimStart("\")
    $collected += @{ filename = $rel; content = ($cleanLines -join "`n") }
}

$snapshot = @{
    server_name = $env:COMPUTERNAME
    os_info = "Windows " + [System.Environment]::OSVersion.Version.ToString()
    files_collected = $collected.Count
    secrets_scrubbed_locally = $scrubbed
    files = $collected
}

$json = $snapshot | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($outputFile, $json, [System.Text.UTF8Encoding]::new($false))
Write-Host ""
Write-Host "OK: Generado $outputFile" -ForegroundColor Green
Write-Host "    Archivos analizados: $($collected.Count) | Secretos censurados en origen: $scrubbed"
Write-Host "Ahora sube ese archivo en Urraka -> Correo, Red y Config -> 3. Configuraciones de Servidor."
"""
        return "urraka_config_collector.bat", script.replace("\r\n", "\n").replace("\n", "\r\n")

    # Default: Linux / macOS Bash (uses Python3 if available for clean JSON escaping, zero extra packages)
    script = r"""#!/usr/bin/env bash
# ==============================================================================
# Urraka - Recolector Seguro de Configuraciones de Servidor (Linux / macOS)
# 100% SOLO LECTURA · Censura contraseñas/claves localmente antes de guardar
# Uso: bash urraka_config_collector.sh [carpeta_proyecto]
# ==============================================================================
set -euo pipefail

SCAN_DIR="${1:-.}"
OUT_FILE="${2:-urraka_server_snapshot.json}"

python3 - "$SCAN_DIR" "$OUT_FILE" <<'PY'
import json, os, platform, re, sys
from pathlib import Path

target = Path(sys.argv[1]).resolve()
out_file = Path(sys.argv[2])
known = {"sshd_config","nginx.conf","apache2.conf","httpd.conf",".htaccess","dockerfile","postgresql.conf","pg_hba.conf","my.cnf","redis.conf","settings.py","application.yml","application.yaml"}
skip = {".git","node_modules",".venv","venv","__pycache__","dist","build"}
sec_re = re.compile(r"(?i)^(\s*[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET_KEY|API_KEY|JWT_SECRET|DB_PASS|ACCESS_KEY|TOKEN)\s*[:=]\s*[\"']?)(?!\s*$|\$\{|<\w+>|change[-_]?me\b|example\b)([^\s#\"']{4,})([\"']?)")

files, seen, scrubbed = [], set(), 0

def add_file(p: Path, label: str):
    global scrubbed
    rp = str(p.resolve())
    if rp in seen or len(files) >= 40:
        return
    try:
        if not p.is_file() or p.stat().st_size == 0 or p.stat().st_size > 262144:
            return
        raw = p.read_text(encoding="utf-8", errors="ignore")
    except Exception:
        return
    seen.add(rp)
    clean = []
    for ln in raw.splitlines():
        new_ln, n = sec_re.subn(r"\1__URRAKA_REDACTED_SECRET__\3", ln)
        scrubbed += n
        clean.append(new_ln)
    files.append({"filename": label, "content": "\n".join(clean)})

for sp in ("/etc/ssh/sshd_config","/etc/nginx/nginx.conf","/etc/apache2/apache2.conf","/etc/httpd/conf/httpd.conf","/etc/redis/redis.conf","/etc/mysql/my.cnf"):
    if Path(sp).is_file():
        add_file(Path(sp), sp)

if target.is_dir():
    for root, dirs, fns in os.walk(target):
        dirs[:] = [d for d in dirs if d not in skip]
        for fn in fns:
            low = fn.lower()
            if low in known or low.startswith((".env","docker-compose")) or low.endswith((".env",".conf",".cnf")):
                p = Path(root) / fn
                add_file(p, str(p.relative_to(target)))

snapshot = {
    "server_name": platform.node() or "Servidor Linux",
    "os_info": f"{platform.system()} {platform.release()}",
    "files_collected": len(files),
    "secrets_scrubbed_locally": scrubbed,
    "files": files,
}
out_file.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"OK: Generado {out_file} ({len(files)} archivos, {scrubbed} secretos censurados en origen).")
print("Ahora sube ese archivo en Urraka -> 4. Correos, Red y Servidores -> 3. Configuraciones de Servidor.")
PY
"""
    return "urraka_config_collector.sh", script

