"""Defensive Technical Audit API router (Authorized Service/Port/CVE Patch Analysis)."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.config_auditor import audit_config_bundle, audit_server_config, build_collector_script
from app.database import get_db
from app.models import User
from app.routers.ai_config import get_or_create_ai_config
from app.security import get_client_ip, get_current_user, record_audit_log
from app.tech_audit import analyze_exposed_services

router = APIRouter(prefix="/api/v1/tech-audit", tags=["Auditoría Técnica Defensiva (Puertos, Parches y Configuraciones)"])


class TechInventoryAnalyzeRequest(BaseModel):
    asset_name: str = Field(default="Servidor Corporativo", min_length=2, max_length=160)
    inventory_text: str = Field(min_length=4, max_length=50000)


class ConfigAuditRequest(BaseModel):
    filename: str = Field(default="servidor.conf", min_length=1, max_length=180)
    content: str = Field(min_length=4, max_length=200000)


class ConfigBundleFileItem(BaseModel):
    filename: str = Field(min_length=1, max_length=240)
    content: str = Field(default="", max_length=262144)


class ConfigBundleAuditRequest(BaseModel):
    server_name: str = Field(default="Servidor Corporativo", min_length=1, max_length=160)
    os_info: str = Field(default="", max_length=120)
    secrets_scrubbed_locally: int = Field(default=0, ge=0)
    files: list[ConfigBundleFileItem] = Field(min_length=1, max_length=50)


@router.post("/analyze-services")
def analyze_services_inventory(
    payload: TechInventoryAnalyzeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = analyze_exposed_services(
        payload.inventory_text,
        asset_name=payload.asset_name.strip(),
        user_ai_config=ai_cfg,
    )
    record_audit_log(
        db,
        action="tech_audit.services_analyzed",
        resource_type="tech_inventory",
        resource_id=payload.asset_name[:60],
        details=(
            f"Inventario '{payload.asset_name}': {result['services_parsed']} servicios, "
            f"{result['findings_count']} hallazgos ({result['critical_count']} críticos)"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return result


@router.post("/analyze-config")
def analyze_server_config_text(
    payload: ConfigAuditRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Detect insecure settings in server/app configuration text (SSH, Nginx, Apache, Docker, DB, .env)."""
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = audit_server_config(
        filename=payload.filename.strip(),
        content=payload.content,
        user_ai_config=ai_cfg,
    )
    record_audit_log(
        db,
        action="tech_audit.config_analyzed",
        resource_type="server_config",
        resource_id=payload.filename[:60],
        details=(
            f"Configuración '{result['filename']}' ({result['detected_type']}): "
            f"nota {result['score']}/100, {result['findings_count']} hallazgos ({result['critical_count']} críticos)"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return result


@router.post("/analyze-config-file")
async def analyze_server_config_file(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Upload a server or application config file (<= 2 MB) to detect insecure settings."""
    raw = await file.read(2 * 1024 * 1024 + 1)
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="El archivo de configuración supera el límite de 2 MB.",
        )
    if not raw:
        raise HTTPException(status_code=400, detail="El archivo está vacío.")

    text_content = raw.decode("utf-8", errors="replace")
    fname = (file.filename or "servidor.conf")[:180]
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = audit_server_config(
        filename=fname,
        content=text_content,
        user_ai_config=ai_cfg,
    )
    record_audit_log(
        db,
        action="tech_audit.config_file_analyzed",
        resource_type="server_config",
        resource_id=fname[:60],
        details=(
            f"Archivo config '{result['filename']}' ({result['detected_type']}): "
            f"nota {result['score']}/100, {result['findings_count']} hallazgos"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return result


@router.post("/analyze-config-bundle")
def analyze_server_config_bundle(
    payload: ConfigBundleAuditRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Audit a multi-file server config snapshot collected by Local Agent or 1-command collector script."""
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = audit_config_bundle(
        server_name=payload.server_name.strip(),
        os_info=payload.os_info.strip(),
        files=[{"filename": f.filename, "content": f.content} for f in payload.files],
        secrets_scrubbed_locally=payload.secrets_scrubbed_locally,
        user_ai_config=ai_cfg,
    )
    record_audit_log(
        db,
        action="tech_audit.config_bundle_analyzed",
        resource_type="server_config_bundle",
        resource_id=payload.server_name[:60],
        details=(
            f"Snapshot servidor '{result['server_name']}': {result['files_scanned']} archivos, "
            f"nota {result['score']}/100, {result['findings_count']} hallazgos"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return result


@router.get("/collector-script/{platform_name}", response_class=PlainTextResponse)
def download_collector_script(
    platform_name: Literal["linux", "windows"],
    _current_user: User = Depends(get_current_user),
):
    """Download a transparent read-only collector script (Bash or PowerShell) that scrubs secrets locally."""
    fname, content = build_collector_script(platform_name)
    return PlainTextResponse(
        content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
