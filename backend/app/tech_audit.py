"""Defensive Technical Exposure & Patch-Verification Analyzer (Authorized Inventory / Nmap -sV)."""

from __future__ import annotations

import re
from typing import Any

from app.ai_assistant import _call_llm_if_configured
from app.models import UserAIConfig

# Standard port exposure risk catalog (strictly defensive hardening)
RISKY_PORTS: dict[int, tuple[str, str, str, str]] = {
    21: (
        "high",
        "FTP transmite credenciales y archivos en texto plano.",
        "Migrar a SFTP (puerto 22) o FTPS explícito sobre TLS 1.2+ y cerrar el puerto 21.",
        "ss -tulpn | grep :21  # o en Windows: Get-NetTCPConnection -LocalPort 21",
    ),
    23: (
        "critical",
        "Telnet carece de cifrado; expone credenciales administrativas en red.",
        "Deshabilitar el servicio Telnet inmediatamente y sustituirlo por SSH con clave pública y MFA.",
        "systemctl status telnet.socket  # verificar que está disabled/inactive",
    ),
    80: (
        "medium",
        "HTTP sin cifrar expuesto; riesgo de interceptación si no redirige estrictamente a HTTPS.",
        "Configurar redirección 301 permanente a HTTPS y activar cabecera HSTS.",
        "curl -I http://localhost  # comprobar redirección 301 a https:// y HSTS",
    ),
    445: (
        "high",
        "SMB expuesto puede permitir movimiento lateral o abuso si SMBv1 sigue habilitado.",
        "Restringir puerto 445 a VLAN interna mediante firewall y desactivar SMBv1.",
        "Get-SmbServerConfiguration | Select EnableSMB1Protocol  # debe ser False",
    ),
    3306: (
        "high",
        "Base de datos MySQL/MariaDB escuchando en red; no debe exponerse fuera de la subred privada.",
        "Vincular bind-address a 127.0.0.1 o red privada cifrada con TLS y firewall restrictivo.",
        "mysql -e \"SHOW VARIABLES LIKE 'bind_address'; SHOW VARIABLES LIKE 'require_secure_transport';\"",
    ),
    3389: (
        "high",
        "RDP expuesto es uno de los vectores principales de intrusión y ransomware.",
        "Cerrar RDP a internet, exigir VPN + MFA, activar NLA y limitar por IP.",
        "Get-ItemProperty 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp' -Name UserAuthentication",
    ),
    5432: (
        "high",
        "PostgreSQL expuesto en red; requiere aislamiento de red y ssl=on obligatorio.",
        "Limitar listen_addresses y pg_hba.conf (hostssl + scram-sha-256).",
        "psql -c 'SHOW ssl; SHOW listen_addresses;'",
    ),
    6379: (
        "critical",
        "Redis expuesto suele carecer de autenticación o TLS por defecto.",
        "Vincular a localhost/VPN, activar requirepass/ACL y deshabilitar exposición pública.",
        "redis-cli CONFIG GET bind ; redis-cli CONFIG GET requirepass",
    ),
    27017: (
        "critical",
        "MongoDB expuesto en red conlleva riesgo grave de fuga masiva de datos (RGPD Art. 32/33).",
        "Activar authorization: enabled, TLS y restringir bindIp a red interna.",
        "mongosh --eval 'db.adminCommand({getCmdLineOpts: 1})'",
    ),
}

# Known CVE advisory rules for defensive version & patch verification (NO exploits!)
VERSION_ADVISORIES: list[dict[str, Any]] = [
    {
        "service": "Apache httpd",
        "pattern": re.compile(r"apache(?:\s+httpd)?[/\s]+(2\.4\.(?:49|50)\b|2\.2\.\d+|2\.4\.[0-3]\d\b)", re.I),
        "severity": "critical",
        "cves": ["CVE-2021-41773", "CVE-2021-42013", "CVE-2023-25690"],
        "patch_check": "apache2 -v && dpkg -l apache2  (o: httpd -v && rpm -q --changelog httpd | grep CVE)",
        "remediation": "Actualizar Apache HTTP Server a la última versión soportada de la rama 2.4.x (>= 2.4.62) y revisar configuración mod_proxy/Require all denied.",
    },
    {
        "service": "OpenSSH",
        "pattern": re.compile(r"openssh[/\s]+([1-7]\.\d+|8\.[0-4]|8\.[5-9]|9\.[0-7])\b", re.I),
        "severity": "high",
        "cves": ["CVE-2024-6387 (regreSSHion, si 8.5p1-9.7p1 en glibc)", "CVE-2023-38408"],
        "patch_check": "ssh -V && apt-cache policy openssh-server  (o: rpm -q --changelog openssh-server | head -n 30)",
        "remediation": "Actualizar OpenSSH a >= 9.8p1 (o parche backport oficial de tu distribución), deshabilitar PasswordAuthentication y exigir claves + MFA.",
    },
    {
        "service": "OpenSSL",
        "pattern": re.compile(r"openssl[/\s]+(0\.\d+|1\.0\.\d+|1\.1\.0\w*|3\.0\.[0-6])\b", re.I),
        "severity": "critical",
        "cves": ["CVE-2022-3602", "CVE-2022-3786", "Rama EOL sin soporte de seguridad"],
        "patch_check": "openssl version -a && dpkg -l openssl",
        "remediation": "Migrar a OpenSSL 3.0.x LTS actualizado o 3.2+ y deshabilitar TLS 1.0/1.1.",
    },
    {
        "service": "nginx",
        "pattern": re.compile(r"nginx[/\s]+(0\.\d+|1\.(?:[0-9]|1[0-9]|2[0-3])\.\d+)\b", re.I),
        "severity": "high",
        "cves": ["CVE-2022-41741", "CVE-2023-44487 (HTTP/2 Rapid Reset)"],
        "patch_check": "nginx -v && apt-cache policy nginx",
        "remediation": "Actualizar Nginx a versión estable/mainline vigente (>= 1.26.x) y configurar límites HTTP/2 y cabeceras de seguridad.",
    },
    {
        "service": "MySQL / MariaDB",
        "pattern": re.compile(r"(?:mysql|mariadb)[/\s]+(5\.[0-7]\.\d+|8\.0\.[0-2]\d)\b", re.I),
        "severity": "high",
        "cves": ["MySQL 5.7 EOL (sin parches desde Oct 2023)", "Oracle CPU advisories"],
        "patch_check": "mysqld --version && dpkg -l mysql-server mariadb-server",
        "remediation": "Actualizar a MySQL 8.0/8.4 LTS o MariaDB 10.11/11.4 LTS con TLS obligatorio.",
    },
    {
        "service": "PHP",
        "pattern": re.compile(r"php[/\s]+(5\.\d+|7\.\d+|8\.0\.\d+)\b", re.I),
        "severity": "critical",
        "cves": ["Rama PHP en End-of-Life (sin actualizaciones de seguridad)", "CVE-2024-4577 (si PHP-CGI Windows)"],
        "patch_check": "php -v && dpkg -l 'php*'",
        "remediation": "Actualizar a PHP 8.2 / 8.3 / 8.4 con soporte activo y deshabilitar exposición de cabeceras X-Powered-By.",
    },
    {
        "service": "Samba",
        "pattern": re.compile(r"samba[/\s]+(3\.\d+|4\.[0-9]\.\d+|4\.1[0-6]\.\d+)\b", re.I),
        "severity": "high",
        "cves": ["CVE-2021-44142", "CVE-2022-32742"],
        "patch_check": "smbd --version && dpkg -l samba",
        "remediation": "Actualizar Samba a rama soportada (>= 4.19/4.20), forzar SMB3 con firma/cifrado y aislar puerto 445.",
    },
]

NMAP_LINE_RE = re.compile(
    r"^(?P<port>\d{1,5})/(?P<proto>tcp|udp)\s+(?P<state>open|filtered|open\|filtered)\s+(?P<service>\S+)(?:\s+(?P<version>.*))?$",
    re.I,
)
SIMPLE_LINE_RE = re.compile(r"^(?P<port>\d{1,5})\s*[:\-,\s]\s*(?P<service>[A-Za-z0-9_.\-/]+)(?:\s+(?P<version>.*))?$")


def analyze_exposed_services(
    inventory_text: str,
    *,
    asset_name: str = "Infraestructura Auditada",
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Parse authorized service/port inventory and produce defensive CVE + patch-verification report."""
    services: list[dict[str, Any]] = []
    findings: list[dict[str, Any]] = []

    for raw_line in inventory_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith(("#", "PORT", "Starting Nmap", "Nmap scan")):
            continue

        m = NMAP_LINE_RE.match(line) or SIMPLE_LINE_RE.match(line)
        if not m:
            continue

        port = int(m.group("port"))
        proto = m.groupdict().get("proto") or "tcp"
        service = m.group("service").strip()
        version = (m.group("version") or "").strip()
        svc_entry = {"port": port, "proto": proto, "service": service, "version": version}
        services.append(svc_entry)

        # 1. Check risky port exposure
        if port in RISKY_PORTS:
            sev, issue, rem, check_cmd = RISKY_PORTS[port]
            findings.append(
                {
                    "port": port,
                    "service": f"{service} {version}".strip(),
                    "severity": sev,
                    "category": "Exposición de Puerto / Servicio",
                    "cves": [],
                    "detail": issue,
                    "patch_verification": check_cmd,
                    "remediation": rem,
                    "mapped_controls": ["mp.com.2", "A.8.8", "RGPD-32", "NIS2-21a"],
                }
            )

        # 2. Check version against known CVE advisory patterns (defensive patch check)
        full_banner = f"{service} {version}".strip()
        for adv in VERSION_ADVISORIES:
            if adv["pattern"].search(full_banner):
                findings.append(
                    {
                        "port": port,
                        "service": full_banner,
                        "severity": adv["severity"],
                        "category": f"Revisión de Parches / CVE ({adv['service']})",
                        "cves": adv["cves"],
                        "detail": (
                            f"La versión reportada («{full_banner}») coincide con ramas históricas afectadas por "
                            f"vulnerabilidades conocidas. Nota: en Linux (Debian/RHEL/Ubuntu) los paquetes pueden incluir "
                            "parches backport sin cambiar el número base; verificar siempre con el gestor de paquetes."
                        ),
                        "patch_verification": adv["patch_check"],
                        "remediation": adv["remediation"],
                        "mapped_controls": ["A.8.8", "NIS2-21e", "op.pl.1", "RGPD-32"],
                    }
                )

    sev_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    findings.sort(key=lambda f: sev_rank.get(f["severity"], 9))

    crit = sum(1 for f in findings if f["severity"] == "critical")
    high = sum(1 for f in findings if f["severity"] == "high")

    finding_lines = "\n".join(
        f"- [{f['severity'].upper()}] Puerto {f['port']} ({f['service']}): {f['detail']} | CVEs: {', '.join(f['cves']) or 'Exposición'}"
        for f in findings[:10]
    )
    prompt = (
        f"Eres Nerdix, auditor defensivo de ciberseguridad. Resume en español (2 párrafos + plan priorizado) "
        f"los resultados de esta auditoría técnica autorizada sobre '{asset_name}':\n"
        f"- Servicios analizados: {len(services)} | Hallazgos: {len(findings)} (Críticos: {crit}, Altos: {high})\n"
        f"{finding_lines or 'Sin hallazgos críticos detectados'}\n"
        "Enfócate únicamente en verificación defensiva de parches, cierre de puertos y cumplimiento ENS/ISO27001/RGPD/NIS2."
    )
    llm_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    if llm_text:
        summary = f"[{provider}] {llm_text.strip()}"
    else:
        summary = (
            f"[nerdix-compliance-engine] Auditoría técnica defensiva sobre «{asset_name}»: se analizaron "
            f"{len(services)} servicio(s) expuesto(s), detectándose {len(findings)} hallazgo(s) "
            f"({crit} críticos y {high} altos). Priorizar la verificación de parches mediante gestor de paquetes "
            f"(confirmando backports oficiales) y el cierre o segmentación de puertos administrativos/bases de datos "
            f"conforme a ISO 27001 (A.8.8), ENS (mp.com.2), RGPD (Art. 32) y NIS2 (Art. 21e)."
        )

    return {
        "asset_name": asset_name,
        "services_parsed": len(services),
        "services": services,
        "findings_count": len(findings),
        "critical_count": crit,
        "high_count": high,
        "findings": findings,
        "nerdix_summary": summary,
    }
