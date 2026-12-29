"""RGPD / LOPDGDD Privacy & ARCO-POL User Rights endpoints (Art. 15, 16, 17, 20 RGPD)."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, PrivacyConsent, Tenant, User, UserAIConfig
from app.routers.ai_config import get_or_create_ai_config
from app.routers.storage_config import get_or_create_storage_config
from app.schemas import (
    PrivacyConsentCreate,
    PrivacyConsentOut,
    PrivacySummaryOut,
    ProfileRectifyRequest,
    RetentionUpdateRequest,
    UserOut,
)
from app.security import (
    get_client_ip,
    get_current_user,
    record_audit_log,
    require_privacy_officer,
)

router = APIRouter(prefix="/api/v1/privacy", tags=["Protección de Datos y Derechos RGPD"])


@router.get("/me", response_model=PrivacySummaryOut)
def get_privacy_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tenant = db.get(Tenant, current_user.tenant_id)
    storage_cfg = get_or_create_storage_config(db, current_user.tenant_id)
    ai_cfg = get_or_create_ai_config(db, current_user)
    consents = db.scalars(
        select(PrivacyConsent)
        .where(PrivacyConsent.user_id == current_user.id)
        .order_by(PrivacyConsent.recorded_at.desc())
    ).all()

    return PrivacySummaryOut(
        user=UserOut.model_validate(current_user),
        retention_days=tenant.retention_days if tenant else 365,
        storage_mode=storage_cfg.mode,
        ai_mode=ai_cfg.mode,
        consents=[PrivacyConsentOut.model_validate(c) for c in consents],
        rgpd_rights=[
            "Acceso y Portabilidad (Art. 15 y 20 RGPD): descarga completa en JSON.",
            "Rectificación (Art. 16 RGPD): edición inmediata de tus datos identificativos.",
            "Supresión / Olvido (Art. 17 RGPD): borrado de cuenta y anonimización criptográfica de logs.",
            "Soberanía de Datos (Art. 25 Privacy by Design): almacenamiento local en tu equipo/servidor.",
        ],
    )


@router.post("/consent", response_model=PrivacyConsentOut, status_code=status.HTTP_201_CREATED)
def record_consent(
    payload: PrivacyConsentCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    entry = PrivacyConsent(
        user_id=current_user.id,
        purpose=payload.purpose,
        granted=payload.granted,
        policy_version=payload.policy_version,
        ip_address=get_client_ip(request),
    )
    db.add(entry)
    record_audit_log(
        db,
        action="privacy.consent_recorded",
        resource_type="privacy_consent",
        resource_id=current_user.id,
        details=f"Consentimiento RGPD '{payload.purpose}' = {payload.granted} ({payload.policy_version})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(entry)
    return PrivacyConsentOut.model_validate(entry)


@router.patch("/profile", response_model=UserOut)
def rectify_profile(
    payload: ProfileRectifyRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """RGPD Art. 16 — Right to Rectification."""
    current_user.full_name = payload.full_name.strip()
    if payload.organization.strip():
        current_user.organization = payload.organization.strip()

    record_audit_log(
        db,
        action="privacy.profile_rectified",
        resource_type="user",
        resource_id=current_user.id,
        details="Rectificación de datos personales (Art. 16 RGPD)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.patch("/retention")
def update_tenant_retention(
    payload: RetentionUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Configure workspace data retention period (Owner / Admin / DPO)."""
    require_privacy_officer(current_user)
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")
    tenant.retention_days = payload.retention_days
    record_audit_log(
        db,
        action="privacy.retention_updated",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Plazo de conservación actualizado a {payload.retention_days} días (Art. 5.1.e RGPD)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"retention_days": tenant.retention_days}


@router.get("/export-my-data")
def export_my_personal_data(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """RGPD Art. 15 & Art. 20 — Right of Access & Data Portability (machine-readable JSON)."""
    consents = db.scalars(
        select(PrivacyConsent).where(PrivacyConsent.user_id == current_user.id)
    ).all()
    ai_cfg = db.scalar(select(UserAIConfig).where(UserAIConfig.user_id == current_user.id))
    my_logs = db.scalars(
        select(AuditLog)
        .where(AuditLog.user_id == current_user.id)
        .order_by(AuditLog.created_at.desc())
        .limit(200)
    ).all()

    record_audit_log(
        db,
        action="privacy.data_exported",
        resource_type="user",
        resource_id=current_user.id,
        details="Exportación portátil de datos personales (Art. 15 y 20 RGPD)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "rgpd_basis": "Art. 15 (Acceso) y Art. 20 (Portabilidad) del Reglamento (UE) 2016/679",
        "personal_profile": {
            "id": current_user.id,
            "tenant_id": current_user.tenant_id,
            "email": current_user.email,
            "full_name": current_user.full_name,
            "organization": current_user.organization,
            "role": current_user.role,
            "created_at": current_user.created_at.isoformat(),
        },
        "ai_preferences": (
            {
                "mode": ai_cfg.mode,
                "provider": ai_cfg.provider,
                "model_name": ai_cfg.model_name,
                "has_encrypted_api_key": bool(ai_cfg.api_key_encrypted),
            }
            if ai_cfg
            else None
        ),
        "consents": [
            {
                "purpose": c.purpose,
                "granted": c.granted,
                "policy_version": c.policy_version,
                "recorded_at": c.recorded_at.isoformat(),
            }
            for c in consents
        ],
        "activity_logs": [
            {
                "action": l.action,
                "resource_type": l.resource_type,
                "details": l.details,
                "created_at": l.created_at.isoformat(),
            }
            for l in my_logs
        ],
    }


@router.delete("/delete-my-account", status_code=status.HTTP_200_OK)
def delete_my_account_erasure(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """RGPD Art. 17 — Right to Erasure ('Derecho al Olvido') with cryptographic log anonymization."""
    anon_hash = hashlib.sha256(current_user.email.encode("utf-8")).hexdigest()[:12]
    anon_email = f"anon_{anon_hash}@redacted.local"
    tenant_id = current_user.tenant_id
    user_id = current_user.id

    # Anonymize immutable security audit trail (keeps forensic integrity without personal PII!)
    db.execute(
        update(AuditLog)
        .where(AuditLog.user_id == user_id)
        .values(user_id=None, user_email=anon_email, ip_address="0.0.0.0")
    )

    # Record anonymized erasure event
    record_audit_log(
        db,
        action="privacy.account_erased",
        resource_type="user",
        resource_id=anon_hash,
        details="Ejercicio de Derecho de Supresión / Olvido (Art. 17 RGPD): cuenta borrada y logs anonimizados.",
        tenant_id=tenant_id,
        ip_address="0.0.0.0",
    )

    db.delete(current_user)
    db.commit()

    return {
        "erased": True,
        "anonymized_audit_token": anon_email,
        "message": "Cuenta eliminada, credenciales destruidas y registros anonimizados conforme al Art. 17 RGPD.",
    }
