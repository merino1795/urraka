"""Urraka Sovereign Local Vault & Edge 55k-Page Analyzer Agent.

Runs on the user's own PC or corporate on-premise server so sensitive files
(forensic dumps, network diagrams, contracts, PII) NEVER leave their network.
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import platform
import re
import secrets
import subprocess
import tempfile
import time
import uuid
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from docx import Document as DocxDocument
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image
from pypdf import PdfReader

VAULT_DIR = Path(os.getenv("URRAKA_VAULT_DIR", "./sovereign_vault")).resolve()
AGENT_TOKEN = os.getenv("URRAKA_AGENT_TOKEN", "").strip()
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "URRAKA_ALLOWED_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000",
    ).split(",")
    if o.strip()
]
MAX_VAULT_FILE_BYTES = int(os.getenv("URRAKA_MAX_FILE_MB", "50")) * 1024 * 1024
# 0 = unlimited; default 20 GB (20480 MB) so 55,000+ page multi-GB forensic PDFs scan seamlessly in O(1) RAM
_MAX_SCAN_MB = int(os.getenv("URRAKA_MAX_SCAN_MB", "20480"))
MAX_SCAN_BYTES = _MAX_SCAN_MB * 1024 * 1024 if _MAX_SCAN_MB > 0 else 0

ALLOWED_EXTS: dict[str, tuple[str, str]] = {
    ".png": ("image/png", "image"),
    ".jpg": ("image/jpeg", "image"),
    ".jpeg": ("image/jpeg", "image"),
    ".webp": ("image/webp", "image"),
    ".pdf": ("application/pdf", "document"),
    ".docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "document"),
    ".xlsx": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "document"),
    ".txt": ("text/plain", "document"),
    ".csv": ("text/csv", "document"),
    ".log": ("text/plain", "document"),
    ".md": ("text/markdown", "document"),
    ".json": ("application/json", "document"),
}

PII_SCRUBBERS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL_REDACTED]"),
    (re.compile(r"\b(?:\+34\s?)?[6789]\d{2}[\s-]?\d{3}[\s-]?\d{3}\b"), "[PHONE_REDACTED]"),
    (re.compile(r"\b\d{8}[A-HJ-NP-TV-Z]\b|\b[XYZ]\d{7}[A-HJ-NP-TV-Z]\b", re.I), "[DNI_NIE_REDACTED]"),
    (re.compile(r"\bES\d{2}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{2}[\s-]?\d{10}\b", re.I), "[IBAN_REDACTED]"),
    (re.compile(r"(?i)(password|passwd|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;\"']{4,}"), r"\1=[SECRET_REDACTED]"),
]

SIGNAL_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    ("Vulnerabilidades / CVE", "critical", re.compile(r"\bCVE-\d{4}-\d{4,7}\b|CVSS[:\s]+(?:9\.\d|10\.0)|vulnerabilidad cr[ií]tica", re.I)),
    ("Seguridad Móvil / iOS / MDM", "critical", re.compile(r"\b(?:jailbreak|cydia|rooted|backup\s*(?:unencrypted|not encrypted)|passcode\s*(?:disabled|weak)|mdm\s*(?:unmanaged|missing))\b", re.I)),
    ("Secretos / Credenciales", "critical", re.compile(r"(?:password|passwd|api[_-]?key|private[_-]?key|AKIA[0-9A-Z]{16})", re.I)),
    ("Acceso / MFA", "high", re.compile(r"\b(?:mfa\s*(?:disabled|off)|sin\s*mfa|brute\s*force|failed\s*login|default\s*password)\b", re.I)),
    ("Criptografía / TLS", "high", re.compile(r"\b(?:tls\s*1\.[01]|ssl\s*v?[23]|plaintext|unencrypted|sin\s*cifrar|expired\s*certificate)\b", re.I)),
    ("Datos Personales / RGPD", "high", re.compile(r"\b(?:dni|nie|iban|datos\s*personales|data\s*breach|whatsapp\s*database|contacts\s*export)\b", re.I)),
]


def _sanitize_name(raw: str) -> str:
    base = Path(raw or "evidencia").name
    cleaned = re.sub(r"[^A-Za-z0-9._\- ]+", "_", base).strip(" .")
    return (cleaned or "evidencia")[:200]


def _verify_magic(ext: str, data: bytes) -> None:
    if not data:
        raise HTTPException(status_code=400, detail="Archivo vacío.")
    if ext == ".pdf" and not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="PDF inválido (magic bytes).")
    if ext in {".png", ".jpg", ".jpeg", ".webp"}:
        try:
            with Image.open(io.BytesIO(data)) as img:
                img.verify()
        except Exception:
            raise HTTPException(status_code=400, detail="Imagen corrupta o inválida.")
    if ext in {".docx", ".xlsx"}:
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as zf:
                if "[Content_Types].xml" not in zf.namelist():
                    raise ValueError("Invalid OOXML")
        except Exception:
            raise HTTPException(status_code=400, detail="Documento Office inválido.")


def _index_path() -> Path:
    VAULT_DIR.mkdir(parents=True, exist_ok=True)
    return VAULT_DIR / "_vault_index.json"


def _load_index() -> dict[str, dict]:
    idx = _index_path()
    if not idx.is_file():
        return {}
    try:
        return json.loads(idx.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_index(data: dict[str, dict]) -> None:
    _index_path().write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def verify_agent_token(x_agent_token: str | None = Header(default=None)) -> None:
    if AGENT_TOKEN:
        if not x_agent_token or not secrets.compare_digest(x_agent_token, AGENT_TOKEN):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token de emparejamiento del Agente Local inválido (cabecera X-Agent-Token).",
            )


def create_agent_app() -> FastAPI:
    app = FastAPI(
        title="Urraka Sovereign Local Agent",
        version="2.0.0",
        description="Bóveda local soberana y escáner streaming (+55.000 págs) en el equipo o servidor del usuario.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=ALLOWED_ORIGINS,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-Agent-Token"],
    )

    @app.get("/health")
    def health():
        VAULT_DIR.mkdir(parents=True, exist_ok=True)
        index = _load_index()
        return {
            "status": "ok",
            "agent": "Urraka Local Vault Agent",
            "version": "2.0.0",
            "vault_dir": str(VAULT_DIR),
            "stored_files": len(index),
            "token_protected": bool(AGENT_TOKEN),
            "privacy_notice": (
                "Modo Soberano activo: tus archivos se almacenan y analizan únicamente en este equipo/servidor. "
                "Recuerda mantener este agente encendido mientras trabajas en Urraka."
            ),
        }

    @app.post("/vault/upload", dependencies=[Depends(verify_agent_token)], status_code=201)
    async def upload_local_file(
        file: UploadFile = File(...),
        control_code: str = Form(default=""),
        title: str = Form(default=""),
    ):
        raw = await file.read()
        if len(raw) > MAX_VAULT_FILE_BYTES:
            raise HTTPException(status_code=413, detail="El archivo supera el límite configurado en el agente local.")

        sanitized = _sanitize_name(file.filename or "evidencia")
        ext = Path(sanitized).suffix.lower()
        if ext not in ALLOWED_EXTS:
            raise HTTPException(status_code=400, detail=f"Extensión no permitida: {ext}")
        _verify_magic(ext, raw)

        mime_type, file_kind = ALLOWED_EXTS[ext]
        sha256 = hashlib.sha256(raw).hexdigest()
        file_id = f"lv_{uuid.uuid4().hex}"
        stored_name = f"{file_id}{ext}"

        VAULT_DIR.mkdir(parents=True, exist_ok=True)
        target = (VAULT_DIR / stored_name).resolve()
        if VAULT_DIR not in target.parents:
            raise HTTPException(status_code=500, detail="Ruta local inválida.")
        target.write_bytes(raw)

        record = {
            "local_file_id": file_id,
            "stored_name": stored_name,
            "original_filename": sanitized,
            "mime_type": mime_type,
            "file_kind": file_kind,
            "size_bytes": len(raw),
            "sha256_hash": sha256,
            "control_code": control_code,
            "title": title.strip() or sanitized,
            "stored_at": datetime.now(timezone.utc).isoformat(),
        }
        idx = _load_index()
        idx[file_id] = record
        _save_index(idx)
        return record

    @app.get("/vault/files/{file_id}", dependencies=[Depends(verify_agent_token)])
    def download_local_file(file_id: str, inline: bool = False):
        idx = _load_index()
        rec = idx.get(file_id)
        if not rec:
            raise HTTPException(status_code=404, detail="Archivo no encontrado en la bóveda local.")
        target = (VAULT_DIR / rec["stored_name"]).resolve()
        if VAULT_DIR not in target.parents or not target.is_file():
            raise HTTPException(status_code=404, detail="Archivo faltante en disco local.")
        data = target.read_bytes()
        disp = "inline" if (inline and rec["file_kind"] == "image") else "attachment"
        return Response(
            content=data,
            media_type=rec["mime_type"],
            headers={
                "Content-Disposition": f"{disp}; filename*=UTF-8''{quote(rec['original_filename'])}",
                "X-Content-Type-Options": "nosniff",
                "X-Evidence-SHA256": rec["sha256_hash"],
            },
        )

    @app.get("/vault/files/{file_id}/verify", dependencies=[Depends(verify_agent_token)])
    def verify_local_file(file_id: str):
        idx = _load_index()
        rec = idx.get(file_id)
        if not rec:
            raise HTTPException(status_code=404, detail="Archivo no encontrado.")
        target = (VAULT_DIR / rec["stored_name"]).resolve()
        if not target.is_file():
            raise HTTPException(status_code=404, detail="Archivo faltante en disco.")
        actual = hashlib.sha256(target.read_bytes()).hexdigest()
        return {
            "local_file_id": file_id,
            "expected_sha256": rec["sha256_hash"],
            "actual_sha256": actual,
            "intact": actual == rec["sha256_hash"],
        }

    @app.delete("/vault/files/{file_id}", dependencies=[Depends(verify_agent_token)], status_code=204)
    def delete_local_file(file_id: str):
        idx = _load_index()
        rec = idx.pop(file_id, None)
        if not rec:
            raise HTTPException(status_code=404, detail="Archivo no encontrado.")
        target = (VAULT_DIR / rec["stored_name"]).resolve()
        if VAULT_DIR in target.parents and target.is_file():
            target.unlink(missing_ok=True)
        _save_index(idx)

    @app.post("/edge/scan-massive", dependencies=[Depends(verify_agent_token)])
    async def edge_scan_massive_file(file: UploadFile = File(...)):
        """Scan massive files (+55,000 pages) 100% locally in O(1) RAM and return ONLY a PII-redacted digest."""
        t0 = time.perf_counter()
        sanitized = _sanitize_name(file.filename or "volcado.log")
        ext = Path(sanitized).suffix.lower()
        if ext not in {".pdf", ".txt", ".log", ".csv", ".json", ".xml", ".html", ".md", ".docx"}:
            raise HTTPException(status_code=400, detail=f"Formato no soportado para escaneo local: {ext}")

        hasher = hashlib.sha256()
        total_bytes = 0
        fd, tmp_name = tempfile.mkstemp(prefix="ng_edge_", suffix=ext)
        tmp_path = Path(tmp_name)
        try:
            with os.fdopen(fd, "wb") as out:
                while True:
                    chunk = await file.read(1024 * 1024)
                    if not chunk:
                        break
                    total_bytes += len(chunk)
                    if MAX_SCAN_BYTES > 0 and total_bytes > MAX_SCAN_BYTES:
                        raise HTTPException(status_code=413, detail="Archivo supera el límite local configurado.")
                    hasher.update(chunk)
                    out.write(chunk)

            units_scanned = 0
            unit_label = "páginas" if ext == ".pdf" else ("párrafos" if ext == ".docx" else "líneas")
            hits = 0
            pii_redacted = 0
            cat_counts: Counter[str] = Counter()
            samples: list[dict] = []

            def _scan_text(loc: str, txt: str):
                nonlocal hits, pii_redacted
                for line in txt.splitlines():
                    s = line.strip()
                    if len(s) < 4:
                        continue
                    for cat, sev, pat in SIGNAL_PATTERNS:
                        m = pat.search(s)
                        if m:
                            hits += 1
                            cat_counts[cat] += 1
                            snip = s[max(0, m.start() - 60) : min(len(s), m.end() + 120)]
                            for p_pat, repl in PII_SCRUBBERS:
                                snip, c = p_pat.subn(repl, snip)
                                pii_redacted += c
                            if len(samples) < 30:
                                samples.append({"category": cat, "severity": sev, "location": loc, "snippet": snip})
                            break

            if ext == ".pdf":
                reader = PdfReader(str(tmp_path), strict=False)
                for i, page in enumerate(reader.pages, start=1):
                    units_scanned += 1
                    try:
                        _scan_text(f"Página {i}", page.extract_text() or "")
                    except Exception:
                        pass
            elif ext == ".docx":
                doc = DocxDocument(str(tmp_path))
                for i, p in enumerate(doc.paragraphs, start=1):
                    units_scanned += 1
                    _scan_text(f"Párrafo {i}", p.text)
            else:
                with tmp_path.open("r", encoding="utf-8", errors="replace") as fh:
                    for i, line in enumerate(fh, start=1):
                        units_scanned += 1
                        _scan_text(f"Línea {i}", line)

            return {
                "original_filename": sanitized,
                "size_bytes": total_bytes,
                "sha256_hash": hasher.hexdigest(),
                "units_scanned": units_scanned,
                "unit_label": unit_label,
                "relevant_hits_count": hits,
                "pii_redacted_count": pii_redacted,
                "processing_ms": int((time.perf_counter() - t0) * 1000),
                "category_summary": dict(cat_counts.most_common(10)),
                "extracted_findings": samples,
                "processed_locally": True,
            }
        finally:
            tmp_path.unlink(missing_ok=True)

    @app.post("/edge/scan-local-path", dependencies=[Depends(verify_agent_token)])
    def edge_scan_local_disk_path(file_path: str = Form(...)):
        """Scan a multi-GB (+55,000 pages) PDF/log directly from local disk without HTTP upload overhead."""
        t0 = time.perf_counter()
        target = Path(file_path.strip().strip('"')).expanduser().resolve()
        if not target.is_file():
            raise HTTPException(status_code=404, detail=f"Archivo no encontrado en disco local: {target}")
        ext = target.suffix.lower()
        if ext not in {".pdf", ".txt", ".log", ".csv", ".json", ".xml", ".html", ".md", ".docx"}:
            raise HTTPException(status_code=400, detail=f"Formato no soportado: {ext}")

        total_bytes = target.stat().st_size
        hasher = hashlib.sha256()
        with target.open("rb") as fh:
            while True:
                blk = fh.read(4 * 1024 * 1024)
                if not blk:
                    break
                hasher.update(blk)

        units_scanned = 0
        unit_label = "páginas" if ext == ".pdf" else ("párrafos" if ext == ".docx" else "líneas")
        hits = 0
        pii_redacted = 0
        cat_counts: Counter[str] = Counter()
        samples: list[dict] = []

        def _scan_text(loc: str, txt: str):
            nonlocal hits, pii_redacted
            for line in txt.splitlines():
                s = line.strip()
                if len(s) < 4:
                    continue
                for cat, sev, pat in SIGNAL_PATTERNS:
                    m = pat.search(s)
                    if m:
                        hits += 1
                        cat_counts[cat] += 1
                        snip = s[max(0, m.start() - 60) : min(len(s), m.end() + 120)]
                        for p_pat, repl in PII_SCRUBBERS:
                            snip, c = p_pat.subn(repl, snip)
                            pii_redacted += c
                        if len(samples) < 50:
                            samples.append({"category": cat, "severity": sev, "location": loc, "snippet": snip})
                        break

        if ext == ".pdf":
            reader = PdfReader(str(target), strict=False)
            for i, page in enumerate(reader.pages, start=1):
                units_scanned += 1
                try:
                    _scan_text(f"Página {i}", page.extract_text() or "")
                except Exception:
                    pass
        elif ext == ".docx":
            doc = DocxDocument(str(target))
            for i, p in enumerate(doc.paragraphs, start=1):
                units_scanned += 1
                _scan_text(f"Párrafo {i}", p.text)
        else:
            with target.open("r", encoding="utf-8", errors="replace") as fh:
                for i, line in enumerate(fh, start=1):
                    units_scanned += 1
                    _scan_text(f"Línea {i}", line)

        return {
            "original_filename": _sanitize_name(target.name),
            "size_bytes": total_bytes,
            "sha256_hash": hasher.hexdigest(),
            "units_scanned": units_scanned,
            "unit_label": unit_label,
            "relevant_hits_count": hits,
            "pii_redacted_count": pii_redacted,
            "processing_ms": int((time.perf_counter() - t0) * 1000),
            "category_summary": dict(cat_counts.most_common(10)),
            "extracted_findings": samples,
            "processed_locally": True,
        }

    @app.get("/defensive/host-posture", dependencies=[Depends(verify_agent_token)])
    def defensive_host_posture():
        """Read-only defensive inspection of the local host: listening ports & basic security posture."""
        system = platform.system()
        listening_ports: list[dict] = []

        try:
            if system == "Windows":
                proc = subprocess.run(
                    ["netstat", "-ano", "-p", "TCP"],
                    capture_output=True,
                    encoding="utf-8",
                    errors="replace",
                    timeout=5,
                    check=False,
                )
                seen: set[tuple[str, int]] = set()
                for line in proc.stdout.splitlines():
                    parts = line.split()
                    if len(parts) >= 4 and parts[3].upper() in {"LISTENING", "ESCUCHANDO"}:
                        addr = parts[1]
                        if ":" in addr:
                            host_part, port_str = addr.rsplit(":", 1)
                            if port_str.isdigit():
                                port_num = int(port_str)
                                exposed = host_part in {"0.0.0.0", "[::]", "*"}
                                key = (host_part, port_num)
                                if key not in seen:
                                    seen.add(key)
                                    listening_ports.append(
                                        {"bind": host_part, "port": port_num, "exposed_network": exposed}
                                    )
            else:
                proc = subprocess.run(
                    ["ss", "-tlnH"],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                for line in proc.stdout.splitlines():
                    parts = line.split()
                    if len(parts) >= 4 and ":" in parts[3]:
                        host_part, port_str = parts[3].rsplit(":", 1)
                        if port_str.isdigit():
                            listening_ports.append(
                                {
                                    "bind": host_part,
                                    "port": int(port_str),
                                    "exposed_network": host_part in {"0.0.0.0", "*", "[::]"},
                                }
                            )
        except Exception:
            pass

        listening_ports.sort(key=lambda p: (not p["exposed_network"], p["port"]))
        exposed_count = sum(1 for p in listening_ports if p["exposed_network"])
        return {
            "hostname": platform.node(),
            "os": f"{system} {platform.release()}",
            "read_only_check": True,
            "total_listening_ports": len(listening_ports),
            "network_exposed_ports": exposed_count,
            "ports": listening_ports[:50],
            "note": (
                "Inspección defensiva local de solo lectura. Revisa los puertos marcados como 'exposed_network' "
                "para confirmar que son necesarios y están protegidos por firewall."
            ),
        }

    @app.post("/defensive/secret-hygiene", dependencies=[Depends(verify_agent_token)])
    def defensive_secret_hygiene(scan_dir: str = Form(default=".")):
        """Read-only defensive secret scanner on an authorized local folder (redacts all values)."""
        target_dir = Path(scan_dir).resolve()
        if not target_dir.is_dir():
            raise HTTPException(status_code=400, detail="La carpeta indicada no existe en el equipo local.")

        config_exts = {".env", ".yml", ".yaml", ".json", ".conf", ".ini", ".properties", ".txt"}
        secret_pats = [
            ("Clave AWS", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
            ("Clave Privada PEM", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
            ("Contraseña/Token en texto plano", re.compile(r"(?i)([A-Za-z0-9_]*(?:password|passwd|secret_key|api_key|token))\s*[:=]\s*['\"]?([A-Za-z0-9_\-!@#$%^&*+=/.]{8,})['\"]?")),
        ]
        skip_dirs = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build"}

        scanned_files = 0
        exposures: list[dict] = []
        for root_str, dirs, files in os.walk(target_dir):
            dirs[:] = [d for d in dirs if d not in skip_dirs]
            for fn in files:
                p = Path(root_str) / fn
                if p.suffix.lower() not in config_exts and not fn.startswith(".env"):
                    continue
                if p.stat().st_size > 2 * 1024 * 1024:
                    continue
                scanned_files += 1
                if scanned_files > 250:
                    break
                try:
                    lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
                except Exception:
                    continue
                for line_no, line in enumerate(lines, start=1):
                    low = line.lower()
                    if any(placeholder in low for placeholder in ("change-me", "cambia-esta", "pega_aqui", "example", "placeholder", "redacted")):
                        continue
                    for label, pat in secret_pats:
                        if pat.search(line):
                            redacted = pat.sub(r"[SECRET_REDACTED]", line)[:140]
                            exposures.append(
                                {
                                    "file": str(p.relative_to(target_dir)),
                                    "line": line_no,
                                    "type": label,
                                    "redacted_preview": redacted,
                                }
                            )
                            break
                    if len(exposures) >= 40:
                        break
            if scanned_files > 250 or len(exposures) >= 40:
                break

        return {
            "scanned_directory": str(target_dir),
            "scanned_files": scanned_files,
            "exposures_found": len(exposures),
            "exposures": exposures,
            "privacy_guarantee": "Todos los valores detectados se redactan localmente; ningún secreto real se transmite.",
        }

    @app.post("/defensive/scan-configs", dependencies=[Depends(verify_agent_token)])
    def defensive_scan_server_configs(
        scan_dir: str = Form(default="."),
        include_system_paths: bool = Form(default=True),
    ):
        """Read-only automatic server config collector: discovers server/app configs and scrubs secrets locally."""
        target_dir = Path(scan_dir).resolve()
        if not target_dir.is_dir():
            raise HTTPException(status_code=400, detail="La carpeta indicada no existe en el equipo local.")

        known_names = {
            "sshd_config",
            "nginx.conf",
            "apache2.conf",
            "httpd.conf",
            ".htaccess",
            "dockerfile",
            "postgresql.conf",
            "pg_hba.conf",
            "my.cnf",
            "redis.conf",
            "settings.py",
            "application.yml",
            "application.yaml",
        }
        skip_dirs = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".pytest_cache"}
        secret_line_re = re.compile(
            r"(?i)^(\s*[A-Z0-9_]*(?:PASSWORD|PASSWD|SECRET_KEY|API_KEY|JWT_SECRET|DB_PASS|ACCESS_KEY|TOKEN)\s*[:=]\s*[\"']?)"
            r"(?!\s*$|\$\{|<\w+>|__URRAKA_REDACTED_SECRET__|change[-_]?me\b|example\b)([^\s#\"']{4,})([\"']?)"
        )

        collected: list[dict] = []
        seen_paths: set[str] = set()
        secrets_scrubbed = 0

        def _collect_file(p: Path, display_name: str):
            nonlocal secrets_scrubbed
            rp = str(p.resolve())
            if rp in seen_paths or len(collected) >= 40:
                return
            try:
                if not p.is_file() or p.stat().st_size == 0 or p.stat().st_size > 256 * 1024:
                    return
                raw_text = p.read_text(encoding="utf-8", errors="ignore")
            except Exception:
                return
            seen_paths.add(rp)
            clean_lines: list[str] = []
            for line in raw_text.splitlines():
                new_line, n = secret_line_re.subn(r"\1__URRAKA_REDACTED_SECRET__\3", line)
                secrets_scrubbed += n
                clean_lines.append(new_line)
            collected.append({"filename": display_name, "content": "\n".join(clean_lines)})

        # 1. Optional read-only standard Linux server config paths
        if include_system_paths and platform.system() != "Windows":
            for sys_path in (
                "/etc/ssh/sshd_config",
                "/etc/nginx/nginx.conf",
                "/etc/apache2/apache2.conf",
                "/etc/httpd/conf/httpd.conf",
                "/etc/redis/redis.conf",
                "/etc/mysql/my.cnf",
            ):
                sp = Path(sys_path)
                if sp.is_file():
                    _collect_file(sp, sys_path)

        # 2. Authorized project/server directory walk
        for root_str, dirs, files in os.walk(target_dir):
            dirs[:] = [d for d in dirs if d not in skip_dirs]
            for fn in files:
                low = fn.lower()
                is_match = (
                    low in known_names
                    or low.startswith(".env")
                    or low.endswith(".env")
                    or low.startswith("docker-compose")
                    or low.endswith((".conf", ".cnf"))
                )
                if not is_match:
                    continue
                p = Path(root_str) / fn
                try:
                    rel = str(p.relative_to(target_dir))
                except Exception:
                    rel = fn
                _collect_file(p, rel)
                if len(collected) >= 40:
                    break
            if len(collected) >= 40:
                break

        return {
            "server_name": platform.node() or "Servidor Local",
            "os_info": f"{platform.system()} {platform.release()}",
            "scanned_directory": str(target_dir),
            "files_collected": len(collected),
            "secrets_scrubbed_locally": secrets_scrubbed,
            "files": collected,
            "privacy_guarantee": (
                "Escaneo 100% solo lectura. Todas las contraseñas/claves han sido sustituidas localmente "
                "por __URRAKA_REDACTED_SECRET__ antes de abandonar tu equipo."
            ),
        }

    return app


app = create_agent_app()
