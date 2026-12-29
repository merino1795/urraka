"""Secure file validation (magic bytes, allowlist, SHA-256) and pluggable storage."""

from __future__ import annotations

import hashlib
import io
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException, status
from PIL import Image
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crypto_utils import decrypt_secret
from app.models import Evidence, EvidenceBlob, TenantStorageConfig

ALLOWED_EXTENSIONS: dict[str, tuple[str, str]] = {
    ".png": ("image/png", "image"),
    ".jpg": ("image/jpeg", "image"),
    ".jpeg": ("image/jpeg", "image"),
    ".webp": ("image/webp", "image"),
    ".pdf": ("application/pdf", "document"),
    ".docx": (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "document",
    ),
    ".xlsx": (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "document",
    ),
    ".txt": ("text/plain", "document"),
    ".csv": ("text/csv", "document"),
    ".md": ("text/markdown", "document"),
    ".json": ("application/json", "document"),
}


@dataclass(frozen=True)
class ValidatedUpload:
    sanitized_filename: str
    extension: str
    mime_type: str
    file_kind: str  # image | document
    size_bytes: int
    sha256_hash: str
    content: bytes


def sanitize_filename(raw_name: str) -> str:
    """Prevent path traversal and control characters in stored display names."""
    base = Path(raw_name or "evidencia").name
    cleaned = re.sub(r"[^A-Za-z0-9._\- ]+", "_", base).strip(" .")
    if not cleaned:
        cleaned = "evidencia"
    return cleaned[:200]


def _verify_magic_bytes(ext: str, content: bytes) -> None:
    """Verify actual binary signature matches the claimed extension."""
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El archivo está vacío.",
        )

    if ext == ".pdf":
        if not content.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Firma binaria inválida: el archivo no es un PDF legítimo.",
            )
    elif ext in {".png", ".jpg", ".jpeg", ".webp"}:
        # Validate header magic bytes AND parse via Pillow to reject polyglots/corrupt images
        valid_sig = (
            (ext == ".png" and content.startswith(b"\x89PNG\r\n\x1a\n"))
            or (ext in {".jpg", ".jpeg"} and content.startswith(b"\xff\xd8\xff"))
            or (ext == ".webp" and content[:4] == b"RIFF" and content[8:12] == b"WEBP")
        )
        if not valid_sig:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Firma binaria inválida para el formato de imagen indicado.",
            )
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.verify()
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Imagen corrupta o no válida.",
            )
    elif ext in {".docx", ".xlsx"}:
        if not content.startswith(b"PK\x03\x04"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Firma binaria inválida: el archivo no es un documento Office válido.",
            )
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                names = set(zf.namelist())
                expected_marker = "word/document.xml" if ext == ".docx" else "xl/workbook.xml"
                if "[Content_Types].xml" not in names or expected_marker not in names:
                    raise ValueError("Missing OOXML structure")
        except Exception:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Estructura Office OOXML inválida o archivo potencialmente manipulado.",
            )
    elif ext in {".txt", ".csv", ".md", ".json"}:
        # Ensure UTF-8 decodable text with no NUL bytes
        if b"\x00" in content:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Archivo de texto inválido (contiene bytes binarios nulos).",
            )
        try:
            content.decode("utf-8")
        except UnicodeDecodeError:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="El archivo de texto debe estar codificado en UTF-8.",
            )


def validate_upload(filename: str, content: bytes) -> ValidatedUpload:
    settings = get_settings()
    if len(content) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"El archivo supera el límite máximo permitido de {settings.max_upload_mb} MB.",
        )

    sanitized = sanitize_filename(filename)
    ext = Path(sanitized).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS.keys()))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tipo de archivo no permitido ({ext or 'sin extensión'}). Permitidos: {allowed}",
        )

    _verify_magic_bytes(ext, content)
    mime_type, file_kind = ALLOWED_EXTENSIONS[ext]
    sha256_hash = hashlib.sha256(content).hexdigest()

    return ValidatedUpload(
        sanitized_filename=sanitized,
        extension=ext,
        mime_type=mime_type,
        file_kind=file_kind,
        size_bytes=len(content),
        sha256_hash=sha256_hash,
        content=content,
    )


def _s3_client():
    import boto3

    settings = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=settings.s3_endpoint_url or None,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key,
        region_name=settings.s3_region,
    )


def _byos_s3_client(tenant_cfg: TenantStorageConfig):
    import boto3

    return boto3.client(
        "s3",
        endpoint_url=tenant_cfg.s3_endpoint_url or None,
        aws_access_key_id=decrypt_secret(tenant_cfg.s3_access_key_encrypted),
        aws_secret_access_key=decrypt_secret(tenant_cfg.s3_secret_key_encrypted),
        region_name=tenant_cfg.s3_region or "auto",
    )


def store_evidence_bytes(
    db: Session,
    evidence: Evidence,
    content: bytes,
    tenant_storage_cfg: TenantStorageConfig | None = None,
) -> None:
    """Persist validated bytes using tenant BYOS S3 or configured SaaS backend."""
    if tenant_storage_cfg and tenant_storage_cfg.mode == "byos_s3" and tenant_storage_cfg.s3_bucket_name:
        evidence.storage_backend = "byos_s3"
        client = _byos_s3_client(tenant_storage_cfg)
        client.put_object(
            Bucket=tenant_storage_cfg.s3_bucket_name,
            Key=evidence.stored_key,
            Body=content,
            ContentType=evidence.mime_type,
            Metadata={"sha256": evidence.sha256_hash},
        )
        return

    settings = get_settings()
    backend = settings.storage_backend
    evidence.storage_backend = backend

    if backend == "database":
        db.add(EvidenceBlob(evidence_id=evidence.id, data=content))
    elif backend == "local":
        base_dir = Path(settings.local_storage_dir).resolve()
        base_dir.mkdir(parents=True, exist_ok=True)
        # Stored key is always a UUID-based safe filename (no user input)
        target = (base_dir / evidence.stored_key).resolve()
        if base_dir not in target.parents:
            raise HTTPException(status_code=500, detail="Ruta de almacenamiento inválida.")
        target.write_bytes(content)
    elif backend == "s3":
        client = _s3_client()
        client.put_object(
            Bucket=settings.s3_bucket_name,
            Key=evidence.stored_key,
            Body=content,
            ContentType=evidence.mime_type,
            Metadata={"sha256": evidence.sha256_hash},
        )
    else:
        raise HTTPException(status_code=500, detail=f"Backend de almacenamiento desconocido: {backend}")


def read_evidence_bytes(
    db: Session,
    evidence: Evidence,
    tenant_storage_cfg: TenantStorageConfig | None = None,
) -> bytes:
    """Retrieve evidence bytes from whichever backend stored it."""
    settings = get_settings()
    backend = evidence.storage_backend

    if backend in {"local_agent", "browser_local"}:
        raise HTTPException(
            status_code=409,
            detail=(
                "Esta evidencia se almacena exclusivamente en el equipo/servidor local del cliente (Zero-Leakage). "
                "Ábrela directamente desde tu Urraka Local Agent o tu carpeta local."
            ),
        )
    if backend == "byos_s3":
        if not tenant_storage_cfg or not tenant_storage_cfg.s3_bucket_name:
            raise HTTPException(status_code=404, detail="Configuración BYOS S3 del tenant no encontrada.")
        client = _byos_s3_client(tenant_storage_cfg)
        response = client.get_object(Bucket=tenant_storage_cfg.s3_bucket_name, Key=evidence.stored_key)
        return response["Body"].read()

    if backend == "database":
        blob = db.get(EvidenceBlob, evidence.id)
        if not blob:
            raise HTTPException(status_code=404, detail="Contenido binario de la evidencia no encontrado.")
        return blob.data
    if backend == "local":
        base_dir = Path(settings.local_storage_dir).resolve()
        target = (base_dir / evidence.stored_key).resolve()
        if base_dir not in target.parents or not target.is_file():
            raise HTTPException(status_code=404, detail="Archivo de evidencia no encontrado en disco.")
        return target.read_bytes()
    if backend == "s3":
        client = _s3_client()
        response = client.get_object(Bucket=settings.s3_bucket_name, Key=evidence.stored_key)
        return response["Body"].read()

    raise HTTPException(status_code=500, detail=f"Backend no soportado: {backend}")


def delete_evidence_bytes(
    evidence: Evidence,
    tenant_storage_cfg: TenantStorageConfig | None = None,
) -> None:
    """Remove stored bytes from external backends (DB blobs cascade automatically)."""
    settings = get_settings()
    if evidence.storage_backend in {"local_agent", "browser_local"}:
        return
    if evidence.storage_backend == "byos_s3" and tenant_storage_cfg and tenant_storage_cfg.s3_bucket_name:
        try:
            client = _byos_s3_client(tenant_storage_cfg)
            client.delete_object(Bucket=tenant_storage_cfg.s3_bucket_name, Key=evidence.stored_key)
        except Exception:
            pass
        return
    if evidence.storage_backend == "local":
        base_dir = Path(settings.local_storage_dir).resolve()
        target = (base_dir / evidence.stored_key).resolve()
        if base_dir in target.parents and target.is_file():
            target.unlink(missing_ok=True)
    elif evidence.storage_backend == "s3":
        try:
            client = _s3_client()
            client.delete_object(Bucket=settings.s3_bucket_name, Key=evidence.stored_key)
        except Exception:
            pass


def generate_storage_key(extension: str) -> str:
    return f"ev_{uuid.uuid4().hex}{extension}"
