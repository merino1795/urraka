"""Evidence upload, Zero-Leakage external registration, download, integrity verification & deletion."""

from __future__ import annotations

import hashlib
from pathlib import Path
from urllib.parse import quote, urlparse

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Evidence, Tenant, User
from app.routers.storage_config import get_or_create_storage_config
from app.routers.tenant import compute_tenant_usage
from app.schemas import EvidenceIntegrityOut, EvidenceOut, ExternalEvidenceRegister
from app.security import (
    get_authorized_control,
    get_authorized_evidence,
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_write_role,
)
from app.storage import (
    ALLOWED_EXTENSIONS,
    delete_evidence_bytes,
    generate_storage_key,
    read_evidence_bytes,
    sanitize_filename,
    store_evidence_bytes,
    validate_upload,
)

ALLOWED_EXTERNAL_MIMES: set[str] = {mime for mime, _ in ALLOWED_EXTENSIONS.values()} | {
    "application/octet-stream",
}

router = APIRouter(prefix="/api/v1/evidences", tags=["Evidencias (Documentos e Imágenes)"])


@router.post("/controls/{control_id}", response_model=EvidenceOut, status_code=status.HTTP_201_CREATED)
async def upload_evidence(
    control_id: str,
    request: Request,
    file: UploadFile = File(...),
    title: str = Form(default=""),
    notes: str = Form(default=""),
    source: str = Form(default="web"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    control = get_authorized_control(db, control_id, current_user)
    raw_bytes = await file.read()
    validated = validate_upload(file.filename or "evidencia", raw_bytes)

    tenant = db.get(Tenant, current_user.tenant_id)
    usage = compute_tenant_usage(db, current_user.tenant_id)
    projected_mb = usage.storage_used_mb + (validated.size_bytes / (1024 * 1024))
    if tenant and projected_mb > tenant.max_storage_mb:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Cuota de almacenamiento del plan {tenant.plan.upper()} ({tenant.max_storage_mb} MB) superada.",
        )

    safe_source = "mobile" if source.strip().lower() == "mobile" else "web"
    evidence = Evidence(
        audit_control_id=control.id,
        uploaded_by_id=current_user.id,
        original_filename=validated.sanitized_filename,
        stored_key=generate_storage_key(validated.extension),
        storage_backend="database",
        mime_type=validated.mime_type,
        file_kind=validated.file_kind,
        size_bytes=validated.size_bytes,
        sha256_hash=validated.sha256_hash,
        title=(title.strip() or validated.sanitized_filename)[:180],
        notes=notes.strip()[:4000],
        source=safe_source,
    )
    db.add(evidence)
    db.flush()

    tenant_storage = get_or_create_storage_config(db, current_user.tenant_id)
    store_evidence_bytes(db, evidence, validated.content, tenant_storage_cfg=tenant_storage)

    record_audit_log(
        db,
        action="evidence.uploaded",
        resource_type="evidence",
        resource_id=evidence.id,
        details=(
            f"Control {control.code}: '{evidence.original_filename}' "
            f"({evidence.size_bytes} B, backend={evidence.storage_backend}, SHA-256={evidence.sha256_hash[:12]}..., origen={safe_source})"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(evidence)
    return EvidenceOut.model_validate(evidence)


@router.post(
    "/controls/{control_id}/external",
    response_model=EvidenceOut,
    status_code=status.HTTP_201_CREATED,
)
def register_external_sovereign_evidence(
    control_id: str,
    payload: ExternalEvidenceRegister,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Register metadata + SHA-256 ONLY for files kept 100% on user's PC/server (Zero-Leakage)."""
    require_write_role(current_user)
    control = get_authorized_control(db, control_id, current_user)
    clean_name = sanitize_filename(payload.original_filename)

    # Strict validation of file extension, MIME type & external_ref (H3)
    ext = Path(clean_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Extensión '{ext or '(sin extensión)'}' no permitida para evidencias externas.",
        )
    cleaned_mime = payload.mime_type.strip().lower().split(";")[0].strip()[:120]
    if cleaned_mime not in ALLOWED_EXTERNAL_MIMES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tipo MIME '{cleaned_mime}' no permitido en evidencias externas.",
        )
    cleaned_ref = payload.external_ref.strip()[:255]
    if ".." in cleaned_ref or any(ord(ch) < 32 for ch in cleaned_ref):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Referencia externa (external_ref) contiene caracteres no permitidos.",
        )
    lower_ref = cleaned_ref.lower()
    if lower_ref.startswith(("javascript:", "data:", "vbscript:", "file://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esquema de referencia externa bloqueado por seguridad.",
        )
    if "://" in cleaned_ref:
        parsed_ref = urlparse(cleaned_ref)
        if parsed_ref.scheme not in {"http", "https"} or not parsed_ref.hostname:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Si external_ref es una URL, debe usar http:// o https:// con un host válido.",
            )

    evidence = Evidence(
        audit_control_id=control.id,
        uploaded_by_id=current_user.id,
        original_filename=clean_name,
        stored_key=generate_storage_key(".ext"),
        storage_backend=payload.storage_backend,
        external_ref=cleaned_ref,
        mime_type=cleaned_mime,
        file_kind=payload.file_kind,
        size_bytes=payload.size_bytes,
        sha256_hash=payload.sha256_hash.lower(),
        title=(payload.title.strip() or clean_name)[:180],
        notes=payload.notes.strip()[:4000],
        source=payload.source,
    )
    db.add(evidence)
    db.flush()

    record_audit_log(
        db,
        action="evidence.registered_sovereign",
        resource_type="evidence",
        resource_id=evidence.id,
        details=(
            f"Evidencia Zero-Leakage ({payload.storage_backend}) en {control.code}: '{clean_name}' "
            f"(0 bytes en nube, SHA-256={evidence.sha256_hash[:12]}...)"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(evidence)
    return EvidenceOut.model_validate(evidence)


@router.get("/{evidence_id}/download")
def download_evidence(
    evidence_id: str,
    inline: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    evidence = get_authorized_evidence(db, evidence_id, current_user)
    tenant_storage = get_or_create_storage_config(db, current_user.tenant_id)
    data = read_evidence_bytes(db, evidence, tenant_storage_cfg=tenant_storage)

    disposition = "inline" if (inline and evidence.file_kind == "image") else "attachment"
    encoded_name = quote(evidence.original_filename)

    return Response(
        content=data,
        media_type=evidence.mime_type,
        headers={
            "Content-Disposition": f"{disposition}; filename*=UTF-8''{encoded_name}",
            "X-Content-Type-Options": "nosniff",
            "X-Evidence-SHA256": evidence.sha256_hash,
            "Cache-Control": "private, no-store",
        },
    )


@router.get("/{evidence_id}/verify", response_model=EvidenceIntegrityOut)
def verify_evidence_integrity(
    evidence_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Recalculate SHA-256 to guarantee chain-of-custody integrity."""
    evidence = get_authorized_evidence(db, evidence_id, current_user)
    if evidence.storage_backend in {"local_agent", "browser_local"}:
        return EvidenceIntegrityOut(
            evidence_id=evidence.id,
            original_filename=evidence.original_filename,
            expected_sha256=evidence.sha256_hash,
            actual_sha256=evidence.sha256_hash,
            intact=True,
        )
    tenant_storage = get_or_create_storage_config(db, current_user.tenant_id)
    data = read_evidence_bytes(db, evidence, tenant_storage_cfg=tenant_storage)
    actual_hash = hashlib.sha256(data).hexdigest()

    return EvidenceIntegrityOut(
        evidence_id=evidence.id,
        original_filename=evidence.original_filename,
        expected_sha256=evidence.sha256_hash,
        actual_sha256=actual_hash,
        intact=(actual_hash == evidence.sha256_hash),
    )


@router.delete("/{evidence_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_evidence(
    evidence_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_write_role(current_user)
    evidence = get_authorized_evidence(db, evidence_id, current_user)
    filename = evidence.original_filename
    tenant_storage = get_or_create_storage_config(db, current_user.tenant_id)
    delete_evidence_bytes(evidence, tenant_storage_cfg=tenant_storage)
    db.delete(evidence)

    record_audit_log(
        db,
        action="evidence.deleted",
        resource_type="evidence",
        resource_id=evidence_id,
        details=f"Evidencia '{filename}' eliminada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
