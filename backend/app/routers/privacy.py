"""RGPD / LOPDGDD Privacy & ARCO-POL User Rights endpoints (Art. 15, 16, 17, 20 RGPD)."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AuditLog,
    AuditProject,
    BillingInvoice,
    DocumentAnalysis,
    EmailSecurityAlert,
    IssuedLicense,
    OsintReport,
    PrivacyConsent,
    SupportTicket,
    Tenant,
    TenantStorageConfig,
    User,
    UserAIConfig,
    Vulnerability,
)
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
    verify_password,
)


class AccountDeleteConfirm(BaseModel):
    password: str = ""
    delete_organization: bool = False


def purge_tenant_data(db: Session, tenant: Tenant) -> int:
    """Cleanly delete a tenant and all dependent rows across SQLite & PostgreSQL, anonymizing audit logs."""
    tenant_id = tenant.id
    user_ids = list(db.scalars(select(User.id).where(User.tenant_id == tenant_id)).all())

    db.execute(
        update(AuditLog)
        .where(AuditLog.tenant_id == tenant_id)
        .values(user_id=None, user_email="anon_tenant@redacted.local", ip_address="0.0.0.0")
    )

    if user_ids:
        db.execute(delete(PrivacyConsent).where(PrivacyConsent.user_id.in_(user_ids)))
        db.execute(delete(UserAIConfig).where(UserAIConfig.user_id.in_(user_ids)))

    for model in (
        EmailSecurityAlert,
        SupportTicket,
        BillingInvoice,
        OsintReport,
        Vulnerability,
        DocumentAnalysis,
        TenantStorageConfig,
    ):
        db.execute(delete(model).where(model.tenant_id == tenant_id))

    db.execute(delete(IssuedLicense).where(IssuedLicense.issued_by_tenant_id == tenant_id))

    # Delete audits through ORM so AuditControl -> Evidence -> EvidenceBlob cascades run on SQLite too
    for audit in db.scalars(select(AuditProject).where(AuditProject.tenant_id == tenant_id)).all():
        db.delete(audit)
    db.flush()

    for u in db.scalars(select(User).where(User.tenant_id == tenant_id)).all():
        db.delete(u)
    db.flush()

    db.delete(tenant)
    return len(user_ids)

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
    payload: AccountDeleteConfirm | None = Body(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """RGPD Art. 17 — Right to Erasure ('Derecho al Olvido') with optional password verification & org cleanup."""
    if payload and payload.password:
        if not verify_password(payload.password, current_user.password_hash):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Contraseña actual incorrecta. Confirma tu contraseña para eliminar la cuenta.",
            )

    if current_user.is_platform_admin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Las cuentas de Operador SuperAdmin deben retirarse primero de PLATFORM_ADMIN_EMAILS.",
        )

    anon_hash = hashlib.sha256(current_user.email.encode("utf-8")).hexdigest()[:12]
    anon_email = f"anon_{anon_hash}@redacted.local"
    tenant_id = current_user.tenant_id
    user_id = current_user.id

    other_users_count = (
        db.scalar(
            select(func.count())
            .select_from(User)
            .where(User.tenant_id == tenant_id, User.id != user_id)
        )
        or 0
    )

    should_purge_org = bool(
        (current_user.role == "owner" and payload and payload.delete_organization)
        or other_users_count == 0
    )

    # Anonymize immutable security audit trail (keeps forensic integrity without personal PII!)
    db.execute(
        update(AuditLog)
        .where(AuditLog.user_id == user_id)
        .values(user_id=None, user_email=anon_email, ip_address="0.0.0.0")
    )

    if should_purge_org:
        tenant = db.get(Tenant, tenant_id)
        if tenant:
            purge_tenant_data(db, tenant)
        record_audit_log(
            db,
            action="privacy.account_and_org_erased",
            resource_type="tenant",
            resource_id=anon_hash,
            details="Ejercicio de Derecho de Supresión (Art. 17 RGPD): cuenta y organización eliminadas y logs anonimizados.",
            tenant_id="",
            ip_address="0.0.0.0",
        )
        db.commit()
        return {
            "erased": True,
            "organization_erased": True,
            "anonymized_audit_token": anon_email,
            "message": "Cuenta y organización eliminadas permanentemente; registros anonimizados conforme al Art. 17 RGPD.",
        }

    # If the leaving user was the owner while teammates remain, promote next senior member to owner
    if current_user.role == "owner":
        successor = db.scalar(
            select(User)
            .where(User.tenant_id == tenant_id, User.id != user_id, User.is_active.is_(True))
            .order_by(User.created_at.asc())
        )
        if successor:
            successor.role = "owner"

    db.execute(delete(PrivacyConsent).where(PrivacyConsent.user_id == user_id))
    db.execute(delete(UserAIConfig).where(UserAIConfig.user_id == user_id))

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
        "organization_erased": False,
        "anonymized_audit_token": anon_email,
        "message": "Cuenta eliminada, credenciales destruidas y registros anonimizados conforme al Art. 17 RGPD.",
    }
