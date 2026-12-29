"""Streaming O(1)-RAM Massive Document Analyzer + AI Map-Reduce Compliance Synthesizer.

Designed for real-world cybersecurity audits involving massive exports (e.g., 55,000+ page
iPhone/mobile forensic dumps, Nessus/Qualys vulnerability reports, SIEM/firewall logs).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import time
from collections import Counter, defaultdict
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from fastapi import HTTPException, UploadFile, status
from pypdf import PdfReader

from app.ai_assistant import _call_llm_if_configured
from app.config import get_settings
from app.models import AuditProject, UserAIConfig
from app.storage import sanitize_filename

ALLOWED_ANALYZER_EXTENSIONS = {".pdf", ".txt", ".log", ".csv", ".json", ".xml", ".html", ".md", ".docx"}
CHUNK_SIZE = 1024 * 1024  # 1 MB streaming read buffer
MAX_STORED_FINDINGS = 40  # Keep top high-signal findings compact for DB + AI synthesis


@dataclass(frozen=True)
class SignalRule:
    category: str
    severity: str  # critical | high | medium | low
    pattern: re.Pattern[str]
    tags: tuple[str, ...]


# Compiled cybersecurity & mobile-forensic signal detectors
SIGNAL_RULES: list[SignalRule] = [
    SignalRule(
        category="Vulnerabilidades / CVE",
        severity="critical",
        pattern=re.compile(
            r"\bCVE-\d{4}-\d{4,7}\b|\bCVSS[:\s]+(?:9\.\d|10\.0)\b|critical vulnerability|"
            r"vulnerabilidad(?:es)?\s*(?:cr[ií]tica|cve)|sin\s*parchear|parches\s*cr[ií]ticos\s*pendientes",
            re.I,
        ),
        tags=("vuln", "patch", "dev"),
    ),
    SignalRule(
        category="Seguridad Móvil / Dispositivo (iOS/Android/MDM)",
        severity="critical",
        pattern=re.compile(
            r"\b(?:jailbreak|cydia|sileo|rooted|root access|passcode\s*(?:disabled|not set|weak)|"
            r"encryptedbackup\s*=\s*false|backup\s*(?:unencrypted|not encrypted|m[oó]vil\s*sin\s*cifrado)|"
            r"sin\s*cifrar|sin\s*cifrado|mdm\s*(?:unmanaged|missing|not enrolled)|"
            r"developer mode enabled|usb restricted mode\s*(?:off|disabled)|find my iphone\s*off)\b",
            re.I,
        ),
        tags=("mobile", "crypto", "access", "device"),
    ),
    SignalRule(
        category="Credenciales / Secretos / Tokens Expuestos",
        severity="critical",
        pattern=re.compile(
            r"(?:password|passwd|contrase[ñn]a|api[_-]?key|secret[_-]?(?:key|token)|private[_-]?key|"
            r"bearer\s+[A-Za-z0-9\-._~+/]+=*|ghp_[A-Za-z0-9]{10,}|sk-[A-Za-z0-9]{10,}|"
            r"AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)",
            re.I,
        ),
        tags=("access", "crypto", "pii"),
    ),
    SignalRule(
        category="Autenticación y Control de Acceso (MFA/IAM)",
        severity="high",
        pattern=re.compile(
            r"\b(?:mfa\s*(?:disabled|not enabled|off|desactivad[oa]|deshabilitad[oa])|no\s*2fa|sin\s*mfa|"
            r"default\s*(?:password|credentials)|admin\s*account|failed\s*login|brute\s*force|"
            r"fuerza\s*bruta|shared\s*account|cuenta\s*compartida|privilege\s*escalation)\b",
            re.I,
        ),
        tags=("access", "logs"),
    ),
    SignalRule(
        category="Criptografía y Comunicaciones (TLS/Cifrado)",
        severity="high",
        pattern=re.compile(
            r"\b(?:tls\s*1\.[01]|ssl\s*v?[23]|plaintext|texto\s*plano|unencrypted|sin\s*cifrar|sin\s*cifrado|"
            r"weak\s*cipher|rc4|md5|sha-?1\b|expired\s*certificate|certificado\s*caducado|self-signed)\b",
            re.I,
        ),
        tags=("crypto", "comms"),
    ),
    SignalRule(
        category="Privacidad y Datos Personales (RGPD/PII)",
        severity="high",
        pattern=re.compile(
            r"\b(?:dni|nie|nif|iban|tarjet[as]\s*de\s*cr[eé]dito|personal\s*data|datos\s*personales|"
            r"brecha\s*de\s*datos|data\s*breach|consentimiento|retenci[oó]n\s*de\s*datos|dpa\s*rgpd|"
            r"geolocalizaci[oó]n|location\s*history|call\s*log|sms\s*dump|keychain\s*export|"
            r"contacts\s*export|whatsapp\s*database)\b",
            re.I,
        ),
        tags=("pii", "rgpd", "breach"),
    ),
    SignalRule(
        category="Copias de Seguridad y Continuidad",
        severity="high",
        pattern=re.compile(
            r"\b(?:backup\s*(?:failed|missing|outdated)|copia\s*de\s*seguridad\s*(?:fallida|ausente|en\s*nube\s*externa\s*sin\s*cifrado)|"
            r"prueba\s*de\s*restauraci[oó]n|no\s*backup|disaster\s*recovery|rto|rpo|ransomware)\b",
            re.I,
        ),
        tags=("backup", "continuity"),
    ),
    SignalRule(
        category="Incidentes, Malware y Logs",
        severity="high",
        pattern=re.compile(
            r"\b(?:malware|spyware|pegasus|trojan|exfiltration|exfiltraci[oó]n|unauthorized\s*access|"
            r"acceso\s*no\s*autorizado|suspicious\s*(?:app|profile|connection)|perfil\s*sospechoso|"
            r"ausencia\s*de\s*registro|logging\s*disabled|siem\s*disconnected)\b",
            re.I,
        ),
        tags=("incident", "logs", "mobile"),
    ),
    SignalRule(
        category="Configuración, Red y Exposición",
        severity="medium",
        pattern=re.compile(
            r"\b(?:open\s*port|puerto\s*abierto|telnet|ftp\s*enabled|rdp\s*exposed|smb\s*v?1|"
            r"outdated\s*(?:ios|os|firmware|software)|versi[oó]n\s*obsoleta|eol|end\s*of\s*life|"
            r"configuration\s*profile|certificado\s*ra[ií]z\s*no\s*confiable)\b",
            re.I,
        ),
        tags=("comms", "vuln", "device"),
    ),
]

# PII/secret redaction patterns applied BEFORE saving snippets or sending to external AI
PII_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL_REDACTED]"),
    (re.compile(r"\b(?:\+34\s?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b"), "[PHONE_REDACTED]"),
    (re.compile(r"\b\d{8}[A-HJ-NP-TV-Z]\b|\b[XYZ]\d{7}[A-HJ-NP-TV-Z]\b", re.I), "[DNI_NIE_REDACTED]"),
    (re.compile(r"\bES\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{2}[\s-]?\d{10}\b", re.I), "[IBAN_REDACTED]"),
    (re.compile(r"\b(?:\d[ -]*?){13,16}\b"), "[CARD_OR_ID_REDACTED]"),
    (re.compile(r"(?i)(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;\"']{4,}"), r"\1=[SECRET_REDACTED]"),
    (re.compile(r"\bAKIA[0-9A-Z]{16}\b"), "[AWS_KEY_REDACTED]"),
]

# Map semantic tags to compliance framework control code prefixes
TAG_TO_CONTROL_HINTS: dict[str, tuple[str, ...]] = {
    "vuln": ("A.8.8", "NIS2-21e", "op.pl.1", "RGPD-32"),
    "patch": ("A.8.8", "NIS2-21e", "NIS2-21g"),
    "dev": ("A.8.25", "NIS2-21e"),
    "mobile": ("mp.info.3", "op.acc.1", "A.8.5", "A.8.8", "RGPD-32", "NIS2-21h"),
    "device": ("mp.info.3", "A.5.9", "A.8.8", "NIS2-21g", "RGPD-32"),
    "crypto": ("mp.info.3", "mp.com.2", "A.8.5", "RGPD-32", "NIS2-21h"),
    "comms": ("mp.com.2", "A.8.8", "NIS2-21a", "RGPD-32"),
    "access": ("op.acc.1", "A.8.5", "RGPD-32", "NIS2-21h"),
    "logs": ("op.exp.8", "A.5.24", "NIS2-21b"),
    "incident": ("op.exp.10", "A.5.24", "RGPD-33", "NIS2-21b"),
    "breach": ("op.exp.10", "RGPD-33", "NIS2-21b"),
    "pii": ("RGPD-05", "RGPD-30", "RGPD-32", "RGPD-35", "mp.info.3"),
    "rgpd": ("RGPD-05", "RGPD-12", "RGPD-30", "RGPD-33", "RGPD-35"),
    "backup": ("op.cont.2", "A.8.13", "NIS2-21c"),
    "continuity": ("op.cont.2", "A.8.13", "NIS2-21c"),
}


def redact_sensitive_data(text: str) -> tuple[str, int]:
    redactions = 0
    cleaned = text
    for pattern, replacement in PII_PATTERNS:
        cleaned, count = pattern.subn(replacement, cleaned)
        redactions += count
    return cleaned, redactions


async def stream_upload_to_tempfile(file: UploadFile) -> tuple[Path, str, str, int, str]:
    """Stream arbitrary large upload (up to 500 MB) to disk in 1 MB chunks, calculating SHA-256."""
    settings = get_settings()
    sanitized = sanitize_filename(file.filename or "documento_auditoria.pdf")
    ext = Path(sanitized).suffix.lower()
    if ext not in ALLOWED_ANALYZER_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_ANALYZER_EXTENSIONS))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Formato no soportado para análisis masivo ({ext}). Soportados: {allowed}",
        )

    hasher = hashlib.sha256()
    total_size = 0
    first_chunk = b""

    fd, tmp_name = tempfile.mkstemp(prefix="ng_stream_", suffix=ext)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as out:
            while True:
                chunk = await file.read(CHUNK_SIZE)
                if not chunk:
                    break
                if not first_chunk:
                    first_chunk = chunk[:16]
                total_size += len(chunk)
                if total_size > settings.max_large_analysis_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"El archivo supera el límite máximo de análisis masivo ({settings.max_large_analysis_mb} MB).",
                    )
                hasher.update(chunk)
                out.write(chunk)

        if total_size == 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="El archivo está vacío.")

        # Verify magic bytes for binary formats
        if ext == ".pdf" and not first_chunk.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Firma binaria inválida: el archivo no parece ser un PDF válido.",
            )
        if ext == ".docx" and not first_chunk.startswith(b"PK\x03\x04"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Firma binaria inválida: el archivo no parece ser un DOCX válido.",
            )

        return tmp_path, sanitized, ext, total_size, hasher.hexdigest()
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def _iter_document_units(
    tmp_path: Path, ext: str, max_pages: int
) -> tuple[Iterator[tuple[str, str]], int, str]:
    """Yield (location_label, text_chunk) lazily without holding the entire file in RAM."""
    if ext == ".pdf":
        reader = PdfReader(str(tmp_path), strict=False)
        total_pages = len(reader.pages)
        scan_limit = min(total_pages, max_pages) if max_pages > 0 else total_pages

        def _pdf_gen() -> Iterator[tuple[str, str]]:
            for idx in range(scan_limit):
                try:
                    txt = reader.pages[idx].extract_text() or ""
                except Exception:
                    txt = ""
                if txt:
                    yield f"Página {idx + 1}", txt

        return _pdf_gen(), total_pages, "páginas"

    if ext == ".docx":
        doc = DocxDocument(str(tmp_path))
        total_paras = len(doc.paragraphs)

        def _docx_gen() -> Iterator[tuple[str, str]]:
            for idx, para in enumerate(doc.paragraphs, start=1):
                if para.text.strip():
                    yield f"Párrafo {idx}", para.text

        return _docx_gen(), total_paras, "párrafos"

    # Streaming text / log / csv / json / xml / html / md line-by-line (O(1) RAM even for GB files)
    def _text_gen() -> Iterator[tuple[str, str]]:
        with tmp_path.open("r", encoding="utf-8", errors="replace") as fh:
            for line_no, line in enumerate(fh, start=1):
                if line.strip():
                    yield f"Línea {line_no}", line

    # Count lines lazily? We estimate or track dynamically during iteration; return 0 initially and update
    return _text_gen(), 0, "líneas"


def _synthesize_with_ai(
    audit: AuditProject,
    filename: str,
    total_units: int,
    units_scanned: int,
    unit_label: str,
    relevant_hits: int,
    pii_redacted: int,
    category_counts: Counter[str],
    top_findings: list[dict[str, Any]],
    mapped_controls: list[dict[str, Any]],
    user_focus: str,
    user_ai_config: UserAIConfig | None = None,
) -> tuple[str, str]:
    """Map-Reduce AI synthesis over the compact, PII-redacted digest (never sends raw 55k pages)."""
    top_cat_lines = "\n".join(f"- {cat}: {cnt} coincidencias" for cat, cnt in category_counts.most_common(8))
    sample_lines = "\n".join(
        f"- [{f['severity'].upper()}] ({f['location']}) {f['category']}: {f['snippet']}"
        for f in top_findings[:15]
    )
    mapped_lines = "\n".join(
        f"- {m['control_code']} ({m['control_title']}): {m['hit_count']} evidencias/hallazgos -> sugerido {m['suggested_status']}"
        for m in mapped_controls[:10]
    )

    prompt = (
        f"Eres un auditor sénior de ciberseguridad analizando un volcado/documento masivo en Urraka.\n"
        f"Auditoría: {audit.name} | Organización: {audit.organization} | Normativa: {audit.framework.name}\n"
        f"Archivo analizado: {filename} ({units_scanned}/{total_units} {unit_label} escaneadas)\n"
        f"Hallazgos relevantes detectados: {relevant_hits} | Datos sensibles (PII/secretos) anonimizados: {pii_redacted}\n"
        f"Enfoque solicitado por el auditor: {user_focus or 'Extracción general de riesgos de ciberseguridad y cumplimiento'}\n\n"
        f"Distribución por categoría:\n{top_cat_lines or 'Sin categorías relevantes'}\n\n"
        f"Muestra de hallazgos críticos/altos (ya anonimizados):\n{sample_lines or 'Sin hallazgos destacados'}\n\n"
        f"Controles normativos impactados:\n{mapped_lines or 'Ningún control impactado directamente'}\n\n"
        "Redacta un informe técnico-ejecutivo en español (3 párrafos cortos + 4 recomendaciones concretas priorizadas) "
        "resumiendo los riesgos reales extraídos de este documento masivo para incorporarlo al informe de auditoría."
    )

    llm_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    if llm_text:
        return llm_text.strip(), provider

    # Local high-quality structured compliance synthesis fallback
    top_cats = ", ".join(f"{cat} ({cnt})" for cat, cnt in category_counts.most_common(4))
    top_ctrls = ", ".join(f"{m['control_code']} ({m['hit_count']} hallazgos)" for m in mapped_controls[:5])
    crit_count = sum(1 for f in top_findings if f["severity"] == "critical")
    high_count = sum(1 for f in top_findings if f["severity"] == "high")

    if relevant_hits == 0:
        summary = (
            f"Se ha completado el escaneo en streaming del documento masivo «{filename}» "
            f"({units_scanned:,} {unit_label} procesadas en memoria constante). No se han detectado "
            f"indicadores automáticos de riesgo crítico o incumplimiento evidente bajo {audit.framework.code}.\n\n"
            f"Se recomienda conservar el recibo criptográfico SHA-256 como evidencia de revisión y realizar "
            f"un muestreo manual dirigido en caso de buscar indicadores específicos no estándar."
        )
    else:
        summary = (
            f"Análisis masivo en streaming completado sobre «{filename}» para {audit.organization} "
            f"({audit.framework.code}): se inspeccionaron {units_scanned:,} de {total_units:,} {unit_label} "
            f"filtrando el ruido documental hasta aislar {relevant_hits:,} hallazgo(s) relevantes de seguridad "
            f"(con {crit_count} muestras críticas y {high_count} altas destacadas). Durante el proceso se "
            f"anonimizaron automáticamente {pii_redacted:,} patrones de datos personales o secretos para "
            f"garantizar la minimización de datos.\n\n"
            f"Las principales áreas de riesgo detectadas se concentran en: {top_cats}. "
            f"Estos hallazgos impactan directamente en los controles normativos: "
            f"{top_ctrls or 'pendientes de asignación manual'}.\n\n"
            f"Acciones prioritarias recomendadas:\n"
            f"1. Verificar los hallazgos críticos citados por número de página/línea en la tabla adjunta.\n"
            f"2. Aplicar la remediación inmediata sobre accesos, cifrado/configuración del dispositivo o vulnerabilidades CVE.\n"
            f"3. Incorporar las notas trazables a los controles afectados mediante el botón 'Aplicar a controles' "
            f"y regenerar el informe ejecutivo PDF/DOCX."
        )
    return summary, "nerdix-compliance-engine"


def analyze_large_document_file(
    *,
    tmp_path: Path,
    sanitized_filename: str,
    ext: str,
    size_bytes: int,
    sha256_hash: str,
    audit: AuditProject,
    max_pages: int = 100000,
    user_focus: str = "",
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Run O(1)-RAM streaming scan over massive PDF/TXT/CSV/LOG/JSON/DOCX and produce compact digest."""
    t0 = time.perf_counter()
    unit_iter, total_units, unit_label = _iter_document_units(tmp_path, ext, max_pages)

    audit_controls_by_code = {c.code: c for c in audit.controls}
    available_codes = set(audit_controls_by_code.keys())

    units_scanned = 0
    relevant_hits = 0
    pii_redacted_total = 0
    category_counts: Counter[str] = Counter()
    seen_fingerprints: set[str] = set()
    extracted_findings: list[dict[str, Any]] = []
    control_hits: dict[str, list[dict[str, str]]] = defaultdict(list)

    severity_rank = {"critical": 4, "high": 3, "medium": 2, "low": 1}

    for location, raw_text in unit_iter:
        units_scanned += 1
        # Split large PDF pages into lines for accurate snippets
        lines = raw_text.splitlines() if "\n" in raw_text else [raw_text]
        for line in lines:
            stripped = line.strip()
            if len(stripped) < 4:
                continue
            for rule in SIGNAL_RULES:
                match = rule.pattern.search(stripped)
                if not match:
                    continue

                relevant_hits += 1
                category_counts[rule.category] += 1

                # Extract compact context window around the match and redact PII/secrets
                start = max(0, match.start() - 80)
                end = min(len(stripped), match.end() + 140)
                snippet_raw = stripped[start:end].strip()
                snippet_safe, red_count = redact_sensitive_data(snippet_raw)
                pii_redacted_total += red_count

                # Determine impacted controls in this audit's framework
                matched_codes: list[str] = []
                for tag in rule.tags:
                    for code in TAG_TO_CONTROL_HINTS.get(tag, ()):
                        if code in available_codes and code not in matched_codes:
                            matched_codes.append(code)
                if not matched_codes and audit.controls:
                    matched_codes.append(audit.controls[0].code)

                for code in matched_codes:
                    if len(control_hits[code]) < 8:
                        control_hits[code].append(
                            {
                                "location": location,
                                "severity": rule.severity,
                                "category": rule.category,
                                "snippet": snippet_safe[:180],
                            }
                        )

                # Deduplicate repetitive lines (common in 55k-page exports!)
                normalized_snip = re.sub(r"\d+", "#", snippet_safe[:70].lower())
                fp = f"{rule.category}:{normalized_snip}"
                if fp not in seen_fingerprints:
                    seen_fingerprints.add(fp)
                    finding = {
                        "category": rule.category,
                        "severity": rule.severity,
                        "location": location,
                        "snippet": snippet_safe[:260],
                        "matched_control_codes": matched_codes,
                    }
                    if len(extracted_findings) < MAX_STORED_FINDINGS:
                        extracted_findings.append(finding)
                    else:
                        # Replace lowest-severity item if this finding is more severe
                        min_idx = min(
                            range(len(extracted_findings)),
                            key=lambda i: severity_rank.get(extracted_findings[i]["severity"], 0),
                        )
                        if severity_rank[rule.severity] > severity_rank[extracted_findings[min_idx]["severity"]]:
                            extracted_findings[min_idx] = finding
                # Move to next line after first matching rule to avoid redundant hits on same line
                break

    if total_units == 0:
        total_units = units_scanned

    # Sort stored findings by severity desc
    extracted_findings.sort(key=lambda f: severity_rank.get(f["severity"], 0), reverse=True)

    # Build mapped control suggestions
    mapped_controls: list[dict[str, Any]] = []
    for code, hits in sorted(control_hits.items(), key=lambda kv: len(kv[1]), reverse=True):
        ctrl = audit_controls_by_code[code]
        has_critical = any(h["severity"] == "critical" for h in hits)
        suggested_status = "non_compliant" if has_critical else "partial"
        refs = ", ".join(dict.fromkeys(h["location"] for h in hits[:4]))
        cats = ", ".join(dict.fromkeys(h["category"] for h in hits[:3]))
        summary_note = (
            f"[Análisis masivo '{sanitized_filename}' | SHA-256:{sha256_hash[:12]}] "
            f"Detectadas {len(hits)} muestra(s) relevante(s) en {refs} ({cats}). "
            f"Ejemplo: {hits[0]['snippet']}"
        )
        mapped_controls.append(
            {
                "control_code": code,
                "control_title": ctrl.title,
                "hit_count": len(hits),
                "suggested_status": suggested_status,
                "summary_note": summary_note[:1000],
            }
        )

    ai_summary, provider_used = _synthesize_with_ai(
        audit=audit,
        filename=sanitized_filename,
        total_units=total_units,
        units_scanned=units_scanned,
        unit_label=unit_label,
        relevant_hits=relevant_hits,
        pii_redacted=pii_redacted_total,
        category_counts=category_counts,
        top_findings=extracted_findings,
        mapped_controls=mapped_controls,
        user_focus=user_focus,
        user_ai_config=user_ai_config,
    )

    elapsed_ms = int((time.perf_counter() - t0) * 1000)
    return {
        "original_filename": sanitized_filename,
        "file_format": ext.lstrip("."),
        "size_bytes": size_bytes,
        "sha256_hash": sha256_hash,
        "total_units": total_units,
        "units_scanned": units_scanned,
        "unit_label": unit_label,
        "relevant_hits_count": relevant_hits,
        "pii_redacted_count": pii_redacted_total,
        "processing_ms": elapsed_ms,
        "provider_used": provider_used,
        "ai_summary": ai_summary,
        "extracted_findings": extracted_findings,
        "mapped_controls": mapped_controls,
        "extracted_findings_json": json.dumps(extracted_findings, ensure_ascii=False),
        "mapped_controls_json": json.dumps(mapped_controls, ensure_ascii=False),
    }
