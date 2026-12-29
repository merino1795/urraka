"""User BYOAI (Local Ollama/LM Studio & Online Gemini/OpenAI) configuration & live test endpoints."""

from __future__ import annotations

from datetime import datetime, timezone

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


def get_or_create_ai_config(db: Session, user: User) -> UserAIConfig:
    cfg = db.scalar(select(UserAIConfig).where(UserAIConfig.user_id == user.id))
    if not cfg:
        cfg = UserAIConfig(user_id=user.id, mode="builtin", provider="builtin", prompt_on_login=True)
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
    cfg.prompt_on_login = True if payload.mode == "local" else payload.prompt_on_login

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
