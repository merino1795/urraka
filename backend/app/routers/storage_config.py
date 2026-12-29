"""Per-Tenant Data Sovereignty & BYOS (Local Agent / Browser Local / BYOS S3 / SaaS Cloud) endpoints."""

from __future__ import annotations

import time

import boto3
import httpx
from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.crypto_utils import decrypt_secret, encrypt_secret, mask_api_key, validate_ai_endpoint_url
from app.database import get_db
from app.models import TenantStorageConfig, User
from app.schemas import StorageTestResponse, TenantStorageConfigOut, TenantStorageConfigUpdate
from app.security import get_client_ip, get_current_user, record_audit_log, require_tenant_admin

router = APIRouter(prefix="/api/v1/storage-config", tags=["Soberanía de Datos y Almacenamiento (BYOS)"])

SOVEREIGNTY_NOTICES: dict[str, str] = {
    "local_agent": (
        "Modo Soberano (Agente Local): tus archivos y volcados se guardan únicamente en tu PC o servidor privado. "
        "El servicio de archivos solo funciona mientras tu agente esté encendido; confirmaremos tu IP dinámica en cada login."
    ),
    "browser_local": (
        "Modo Zero-Cloud (Navegador Local): los archivos permanecen en el disco de tu equipo mediante File System Access API. "
        "Urraka solo registra metadatos y firmas SHA-256 (0 bytes subidos a la nube)."
    ),
    "byos_s3": (
        "Modo BYOS (Servidor Propio S3/MinIO/R2): los archivos se almacenan directamente en tu propio bucket con credenciales cifradas Fernet."
    ),
    "saas_cloud": (
        "Modo Cloud Gestionado: evidencias almacenadas en la infraestructura del SaaS (Neon/S3) con validación magic-bytes y SHA-256."
    ),
}


def get_or_create_storage_config(db: Session, tenant_id: str) -> TenantStorageConfig:
    cfg = db.scalar(select(TenantStorageConfig).where(TenantStorageConfig.tenant_id == tenant_id))
    if not cfg:
        cfg = TenantStorageConfig(tenant_id=tenant_id, mode="saas_cloud", prompt_on_login=True)
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _serialize(cfg: TenantStorageConfig) -> TenantStorageConfigOut:
    return TenantStorageConfigOut(
        mode=cfg.mode,  # type: ignore[arg-type]
        local_agent_url=cfg.local_agent_url,
        has_local_agent_token=bool(cfg.local_agent_token_encrypted),
        local_agent_token_hint=cfg.local_agent_token_hint,
        s3_endpoint_url=cfg.s3_endpoint_url,
        s3_bucket_name=cfg.s3_bucket_name,
        s3_region=cfg.s3_region,
        has_s3_credentials=bool(cfg.s3_access_key_encrypted and cfg.s3_secret_key_encrypted),
        s3_key_hint=cfg.s3_key_hint,
        prompt_on_login=cfg.prompt_on_login,
        sovereignty_notice=SOVEREIGNTY_NOTICES.get(cfg.mode, ""),
        last_status=cfg.last_status,
    )


@router.get("", response_model=TenantStorageConfigOut)
def get_storage_config(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_storage_config(db, current_user.tenant_id)
    return _serialize(cfg)


@router.put("", response_model=TenantStorageConfigOut)
def update_storage_config(
    payload: TenantStorageConfigUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    cfg = get_or_create_storage_config(db, current_user.tenant_id)

    if payload.local_agent_url:
        cfg.local_agent_url = validate_ai_endpoint_url(payload.local_agent_url, "local")
    else:
        cfg.local_agent_url = ""

    if payload.local_agent_token and payload.local_agent_token.strip():
        tok = payload.local_agent_token.strip()
        cfg.local_agent_token_encrypted = encrypt_secret(tok)
        cfg.local_agent_token_hint = mask_api_key(tok)

    if payload.s3_endpoint_url:
        cfg.s3_endpoint_url = validate_ai_endpoint_url(payload.s3_endpoint_url, "online")
    else:
        cfg.s3_endpoint_url = ""

    cfg.mode = payload.mode
    cfg.s3_bucket_name = payload.s3_bucket_name.strip()
    cfg.s3_region = payload.s3_region.strip() or "auto"
    cfg.prompt_on_login = True if payload.mode == "local_agent" else payload.prompt_on_login

    if payload.s3_access_key and payload.s3_access_key.strip():
        ak = payload.s3_access_key.strip()
        cfg.s3_access_key_encrypted = encrypt_secret(ak)
        cfg.s3_key_hint = mask_api_key(ak)
    if payload.s3_secret_key and payload.s3_secret_key.strip():
        cfg.s3_secret_key_encrypted = encrypt_secret(payload.s3_secret_key.strip())

    cfg.last_status = "configured"
    record_audit_log(
        db,
        action="storage_config.updated",
        resource_type="tenant_storage_config",
        resource_id=cfg.id,
        details=f"Modo de soberanía de datos actualizado a {cfg.mode}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(cfg)
    return _serialize(cfg)


@router.post("/test", response_model=StorageTestResponse)
def test_storage_connection(
    payload: TenantStorageConfigUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_storage_config(db, current_user.tenant_id)
    t0 = time.perf_counter()

    if payload.mode in {"saas_cloud", "browser_local"}:
        return StorageTestResponse(
            reachable=True,
            mode=payload.mode,
            message=(
                "Almacenamiento local del navegador listo (File System Access API · 0 bytes en la nube)."
                if payload.mode == "browser_local"
                else "Almacenamiento SaaS Cloud gestionado operativo."
            ),
            latency_ms=1,
        )

    if payload.mode == "local_agent":
        url = validate_ai_endpoint_url(payload.local_agent_url, "local") if payload.local_agent_url else ""
        if not url:
            return StorageTestResponse(
                reachable=False,
                mode="local_agent",
                message="Indica la IP o URL de tu Urraka Local Agent (ej. http://127.0.0.1:8787).",
            )
        try:
            with httpx.Client(timeout=6.0) as client:
                r = client.get(f"{url}/health")
                r.raise_for_status()
                info = r.json()
                ms = int((time.perf_counter() - t0) * 1000)
                cfg.last_status = "connected"
                db.commit()
                return StorageTestResponse(
                    reachable=True,
                    mode="local_agent",
                    message=f"Conectado al Agente Local ({info.get('stored_files', 0)} archivo(s) en tu equipo).",
                    latency_ms=ms,
                )
        except Exception as exc:
            cfg.last_status = "unreachable"
            db.commit()
            return StorageTestResponse(
                reachable=False,
                mode="local_agent",
                message=f"Agente Local inaccesible ({type(exc).__name__}). Verifica que esté encendido y la IP sea correcta.",
                latency_ms=int((time.perf_counter() - t0) * 1000),
            )

    if payload.mode == "byos_s3":
        endpoint = validate_ai_endpoint_url(payload.s3_endpoint_url, "online") if payload.s3_endpoint_url else ""
        ak = (payload.s3_access_key or "").strip() or decrypt_secret(cfg.s3_access_key_encrypted)
        sk = (payload.s3_secret_key or "").strip() or decrypt_secret(cfg.s3_secret_key_encrypted)
        if not (endpoint and payload.s3_bucket_name and ak and sk):
            return StorageTestResponse(
                reachable=False,
                mode="byos_s3",
                message="Completa endpoint HTTPS, bucket, Access Key y Secret Key de tu servidor S3/MinIO/R2.",
            )
        try:
            client = boto3.client(
                "s3",
                endpoint_url=endpoint,
                aws_access_key_id=ak,
                aws_secret_access_key=sk,
                region_name=payload.s3_region or "auto",
            )
            client.head_bucket(Bucket=payload.s3_bucket_name.strip())
            ms = int((time.perf_counter() - t0) * 1000)
            cfg.last_status = "connected"
            db.commit()
            return StorageTestResponse(
                reachable=True,
                mode="byos_s3",
                message=f"Bucket propio '{payload.s3_bucket_name}' accesible correctamente.",
                latency_ms=ms,
            )
        except Exception as exc:
            cfg.last_status = "unreachable"
            db.commit()
            return StorageTestResponse(
                reachable=False,
                mode="byos_s3",
                message=f"No se pudo verificar el bucket S3 ({type(exc).__name__}).",
                latency_ms=int((time.perf_counter() - t0) * 1000),
            )

    return StorageTestResponse(reachable=False, mode=payload.mode, message="Modo no soportado.")
