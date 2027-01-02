"""User BYOAI (Local Ollama/LM Studio & Online Gemini/OpenAI) configuration & live test endpoints."""

from __future__ import annotations

import ipaddress
from datetime import datetime, timezone
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai_assistant import LOCAL_AI_WARNING, test_ai_connection
from app.crypto_utils import decrypt_secret, encrypt_secret, mask_api_key, validate_ai_endpoint_url
from app.database import get_db
from app.models import User, UserAIConfig
from app.schemas import (
    AITestConnectionRequest,
    AITestConnectionResponse,
    UserAIConfigOut,
    UserAIConfigUpdate,
)
from app.security import get_client_ip, get_current_user, record_audit_log

router = APIRouter(prefix="/api/v1/ai-config", tags=["Configuración IA (Local y Online)"])


def _is_direct_local_host(url: str) -> bool:
    """Return True if URL points directly to localhost or a private LAN IP (not a temporary public tunnel)."""
    if not url:
        return False
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return False
    if not host:
        return False
    if host in {"localhost", "127.0.0.1", "::1", "host.docker.internal"} or host.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


def _is_local_request_origin(request: Request) -> bool:
    """Return True if Urraka itself is being accessed locally (localhost / LAN) rather than from cloud hosting."""
    host_header = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(":")[0].lower()
    if host_header in {"localhost", "127.0.0.1", "::1"} or host_header.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(host_header)
        return ip.is_loopback or ip.is_private
    except ValueError:
        return False


def get_or_create_ai_config(db: Session, user: User) -> UserAIConfig:
    cfg = db.scalar(select(UserAIConfig).where(UserAIConfig.user_id == user.id))
    if not cfg:
        # If the company (tenant) already configured builtin or online AI, inherit it silently without prompting again
        tenant_default = db.scalar(
            select(UserAIConfig)
            .join(User, User.id == UserAIConfig.user_id)
            .where(
                User.tenant_id == user.tenant_id,
                UserAIConfig.last_status != "unverified",
                UserAIConfig.mode.in_(["builtin", "online"]),
            )
            .order_by(UserAIConfig.updated_at.desc())
        )
        if tenant_default:
            cfg = UserAIConfig(
                user_id=user.id,
                mode=tenant_default.mode,
                provider=tenant_default.provider,
                endpoint_url=tenant_default.endpoint_url,
                model_name=tenant_default.model_name,
                api_key_encrypted=tenant_default.api_key_encrypted,
                api_key_hint=tenant_default.api_key_hint,
                prompt_on_login=False,
                last_status="configured",
            )
        else:
            cfg = UserAIConfig(
                user_id=user.id,
                mode="builtin",
                provider="builtin",
                prompt_on_login=True,
                last_status="unverified",
            )
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _serialize_config(cfg: UserAIConfig) -> UserAIConfigOut:
    return UserAIConfigOut(
        mode=cfg.mode,  # type: ignore[arg-type]
        provider=cfg.provider,  # type: ignore[arg-type]
        endpoint_url=cfg.endpoint_url,
        model_name=cfg.model_name,
        has_api_key=bool(cfg.api_key_encrypted),
        api_key_hint=cfg.api_key_hint,
        prompt_on_login=cfg.prompt_on_login,
        local_warning=LOCAL_AI_WARNING if cfg.mode == "local" else "",
        last_status=cfg.last_status,
        last_verified_at=cfg.last_verified_at,
    )


@router.get("", response_model=UserAIConfigOut)
def get_my_ai_config(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_ai_config(db, current_user)
    return _serialize_config(cfg)


@router.put("", response_model=UserAIConfigOut)
def save_my_ai_config(
    payload: UserAIConfigUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = get_or_create_ai_config(db, current_user)
    validated_url = validate_ai_endpoint_url(payload.endpoint_url, payload.mode) if payload.endpoint_url else ""

    cfg.mode = payload.mode
    cfg.provider = payload.provider
    cfg.endpoint_url = validated_url
    cfg.model_name = payload.model_name.strip()

    # Smart login prompt policy:
    # - Builtin / Online: never nag on login unless user explicitly opted in (builtin always False).
    # - Local on same local machine/LAN: no need to prompt on login.
    # - Local via remote tunnel / cloud deployment: prompt on login so user can refresh dynamic IP/tunnel URL.
    if payload.mode == "builtin":
        cfg.prompt_on_login = False
    elif payload.mode == "local":
        same_local_env = _is_local_request_origin(request) and _is_direct_local_host(validated_url)
        cfg.prompt_on_login = False if same_local_env else True
    else:
        cfg.prompt_on_login = bool(payload.prompt_on_login)

    if payload.clear_api_key:
        cfg.api_key_encrypted = ""
        cfg.api_key_hint = ""
    elif payload.api_key is not None and payload.api_key.strip():
        raw_key = payload.api_key.strip()
        cfg.api_key_encrypted = encrypt_secret(raw_key)
        cfg.api_key_hint = mask_api_key(raw_key)

    cfg.last_status = "configured"

    record_audit_log(
        db,
        action="ai_config.updated",
        resource_type="user_ai_config",
        resource_id=cfg.id,
        details=f"IA configurada: mode={cfg.mode}, provider={cfg.provider}, model={cfg.model_name or 'default'}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(cfg)
    return _serialize_config(cfg)


@router.post("/test", response_model=AITestConnectionResponse)
def test_my_ai_connection(
    payload: AITestConnectionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Test reachability of the user's Local (dynamic IP) or Online AI before using it."""
    cfg = get_or_create_ai_config(db, current_user)
    validated_url = validate_ai_endpoint_url(payload.endpoint_url, payload.mode) if payload.endpoint_url else ""

    # Use newly entered key if provided, otherwise fall back to stored encrypted key
    api_key = (
        payload.api_key.strip()
        if (payload.api_key and payload.api_key.strip())
        else decrypt_secret(cfg.api_key_encrypted)
    )

    result = test_ai_connection(
        mode=payload.mode,
        provider=payload.provider,
        endpoint_url=validated_url,
        model_name=payload.model_name.strip(),
        api_key=api_key,
    )

    cfg.last_status = "connected" if result["reachable"] else "unreachable"
    if result["reachable"]:
        cfg.last_verified_at = datetime.now(timezone.utc)
    db.commit()

    return AITestConnectionResponse(**result)
