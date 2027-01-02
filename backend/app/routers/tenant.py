"""Multi-tenant SaaS Workspace, Team RBAC & Subscription Plan endpoints."""

from __future__ import annotations

import hashlib

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditControl, AuditLog, AuditProject, Evidence, PrivacyConsent, SAAS_PLANS, Tenant, User, UserAIConfig
from app.schemas import (
    TenantMemberCreate,
    TenantMemberUpdate,
    TenantOut,
    TenantPlanUpdate,
    TenantUpdate,
    TenantUsageOut,
    UserOut,
)
from app.security import (
    get_client_ip,
    get_current_user,
    hash_password,
    record_audit_log,
    require_tenant_admin,
    validate_password_strength,
)

router = APIRouter(prefix="/api/v1/tenant", tags=["SaaS Multi-Tenant y Equipo"])


def compute_tenant_usage(db: Session, tenant_id: str) -> TenantUsageOut:
    audits_used = (
        db.scalar(select(func.count()).select_from(AuditProject).where(AuditProject.tenant_id == tenant_id))
        or 0
    )
    members_used = (
        db.scalar(select(func.count()).select_from(User).where(User.tenant_id == tenant_id, User.is_active.is_(True)))
        or 0
    )
    storage_bytes = (
        db.scalar(
            select(func.coalesce(func.sum(Evidence.size_bytes), 0))
            .join(AuditControl, Evidence.audit_control_id == AuditControl.id)
            .join(AuditProject, AuditControl.audit_id == AuditProject.id)
            .where(AuditProject.tenant_id == tenant_id)
        )
        or 0
    )
    tenant = db.get(Tenant, tenant_id)
    return TenantUsageOut(
        audits_used=audits_used,
        members_used=members_used,
        storage_used_mb=round(storage_bytes / (1024 * 1024), 2),
        ai_used_count=tenant.ai_used_count if tenant else 0,
    )


def serialize_tenant(db: Session, tenant: Tenant) -> TenantOut:
    return TenantOut(
        id=tenant.id,
        name=tenant.name,
        slug=tenant.slug,
        plan=tenant.plan,
        plan_label=str(SAAS_PLANS.get(tenant.plan, SAAS_PLANS["free"])["label"]),
        subscription_status=tenant.subscription_status,
        billing_provider=tenant.billing_provider,
        current_period_end=tenant.current_period_end,
        max_audits=tenant.max_audits,
        max_storage_mb=tenant.max_storage_mb,
        max_members=tenant.max_members,
        ai_monthly_quota=tenant.ai_monthly_quota,
        created_at=tenant.created_at,
        usage=compute_tenant_usage(db, tenant.id),
    )


@router.get("", response_model=TenantOut)
def get_my_tenant(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")
    return serialize_tenant(db, tenant)


@router.patch("", response_model=TenantOut)
def update_my_tenant(
    payload: TenantUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    new_name = payload.name.strip()
    if len(new_name) < 2:
        raise HTTPException(status_code=400, detail="El nombre de la empresa debe tener al menos 2 caracteres.")

    tenant.name = new_name
    db.execute(
        update(User).where(User.tenant_id == tenant.id).values(organization=new_name)
    )
    record_audit_log(
        db,
        action="tenant.name_updated",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Nombre de empresa actualizado a «{new_name}»",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return serialize_tenant(db, tenant)


@router.patch("/plan", response_model=TenantOut)
def update_tenant_plan(
    payload: TenantPlanUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    plan_cfg = SAAS_PLANS[payload.plan]
    tenant.plan = payload.plan
    tenant.max_audits = int(plan_cfg["max_audits"])
    tenant.max_storage_mb = int(plan_cfg["max_storage_mb"])
    tenant.max_members = int(plan_cfg["max_members"])
    tenant.ai_monthly_quota = int(plan_cfg["ai_monthly_quota"])

    record_audit_log(
        db,
        action="tenant.plan_updated",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Plan SaaS actualizado a {payload.plan.upper()}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return serialize_tenant(db, tenant)


@router.get("/members", response_model=list[UserOut])
def list_tenant_members(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    members = db.scalars(
        select(User).where(User.tenant_id == current_user.tenant_id).order_by(User.created_at.asc())
    ).all()
    return [UserOut.model_validate(m) for m in members]


@router.post("/members", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def add_tenant_member(
    payload: TenantMemberCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    tenant = db.get(Tenant, current_user.tenant_id)
    usage = compute_tenant_usage(db, current_user.tenant_id)
    if tenant and usage.members_used >= tenant.max_members:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Límite de miembros alcanzado ({tenant.max_members}) para el plan {tenant.plan.upper()}. Actualiza el plan.",
        )

    email = payload.email.lower().strip()
    validate_password_strength(payload.password)
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Ese correo ya está registrado.")

    member = User(
        tenant_id=current_user.tenant_id,
        email=email,
        full_name=payload.full_name.strip(),
        organization=tenant.name if tenant else current_user.organization,
        role=payload.role,
        password_hash=hash_password(payload.password),
    )
    db.add(member)
    db.flush()

    record_audit_log(
        db,
        action="tenant.member_added",
        resource_type="user",
        resource_id=member.id,
        details=f"Miembro {member.email} añadido con rol {member.role}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(member)
    return UserOut.model_validate(member)


@router.delete("/members/{member_id}", status_code=status.HTTP_200_OK)
def delete_tenant_member(
    member_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permanently delete a team member from the company workspace (Owner / Admin)."""
    require_tenant_admin(current_user)
    member = db.get(User, member_id)
    if not member or member.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Miembro no encontrado en tu organización.")
    if member.id == current_user.id:
        raise HTTPException(
            status_code=400,
            detail="Para borrar tu propia cuenta usa la opción «Eliminar mi cuenta» en Mi Perfil.",
        )
    if member.role == "owner":
        raise HTTPException(status_code=403, detail="No se puede eliminar al responsable propietario de la empresa.")
    if member.is_platform_admin:
        raise HTTPException(status_code=403, detail="No se puede eliminar una cuenta de Operador de plataforma.")

    anon_hash = hashlib.sha256(member.email.encode("utf-8")).hexdigest()[:12]
    anon_email = f"anon_{anon_hash}@redacted.local"
    deleted_email = member.email

    db.execute(
        update(AuditLog)
        .where(AuditLog.user_id == member.id)
        .values(user_id=None, user_email=anon_email, ip_address="0.0.0.0")
    )
    db.execute(delete(PrivacyConsent).where(PrivacyConsent.user_id == member.id))
    db.execute(delete(UserAIConfig).where(UserAIConfig.user_id == member.id))

    db.delete(member)
    record_audit_log(
        db,
        action="tenant.member_deleted",
        resource_type="user",
        resource_id=anon_hash,
        details=f"Miembro {deleted_email} eliminado definitivamente del equipo y logs anonimizados.",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"deleted": True, "message": f"Cuenta de {deleted_email} eliminada correctamente."}


@router.patch("/members/{member_id}", response_model=UserOut)
def update_tenant_member(
    member_id: str,
    payload: TenantMemberUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    member = db.get(User, member_id)
    if not member or member.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Miembro no encontrado en tu organización.")
    if member.role == "owner" and current_user.role != "owner":
        raise HTTPException(status_code=403, detail="Solo el responsable propietario puede modificar al propietario.")

    updates = payload.model_dump(exclude_unset=True)
    changed_fields: list[str] = []

    if "full_name" in updates and updates["full_name"] is not None:
        cleaned = updates["full_name"].strip()
        if len(cleaned) < 2:
            raise HTTPException(status_code=400, detail="El nombre debe tener al menos 2 caracteres.")
        member.full_name = cleaned
        changed_fields.append("nombre")

    if "role" in updates and updates["role"] is not None:
        if member.role == "owner":
            raise HTTPException(status_code=400, detail="No se puede cambiar el rol del propietario de la empresa.")
        member.role = updates["role"]
        changed_fields.append(f"rol={updates['role']}")

    if "is_active" in updates and updates["is_active"] is not None:
        if member.role == "owner" and not updates["is_active"]:
            raise HTTPException(status_code=400, detail="No se puede desactivar al propietario de la empresa.")
        member.is_active = updates["is_active"]
        changed_fields.append(f"activo={updates['is_active']}")

    if "new_password" in updates and updates["new_password"]:
        validate_password_strength(updates["new_password"])
        member.password_hash = hash_password(updates["new_password"])
        changed_fields.append("contraseña_restablecida")

    if not changed_fields:
        return UserOut.model_validate(member)

    record_audit_log(
        db,
        action="tenant.member_updated",
        resource_type="user",
        resource_id=member.id,
        details=f"Miembro {member.email} actualizado ({', '.join(changed_fields)})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(member)
    return UserOut.model_validate(member)


@router.delete("/members/{member_id}", status_code=status.HTTP_200_OK)
def delete_tenant_member(
    member_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Permanently delete a team member from the company workspace (Owner / Admin)."""
    require_tenant_admin(current_user)
    member = db.get(User, member_id)
    if not member or member.tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Miembro no encontrado en tu organización.")
    if member.id == current_user.id:
        raise HTTPException(
            status_code=400,
            detail="Para borrar tu propia cuenta usa la opción «Eliminar mi cuenta» en Mi Perfil.",
        )
    if member.role == "owner":
        raise HTTPException(status_code=403, detail="No se puede eliminar al responsable propietario de la empresa.")
    if member.is_platform_admin:
        raise HTTPException(status_code=403, detail="No se puede eliminar una cuenta de Operador de plataforma.")

    anon_hash = hashlib.sha256(member.email.encode("utf-8")).hexdigest()[:12]
    anon_email = f"anon_{anon_hash}@redacted.local"
    deleted_email = member.email

    db.execute(
        update(AuditLog)
        .where(AuditLog.user_id == member.id)
        .values(user_id=None, user_email=anon_email, ip_address="0.0.0.0")
    )
    db.execute(delete(PrivacyConsent).where(PrivacyConsent.user_id == member.id))
    db.execute(delete(UserAIConfig).where(UserAIConfig.user_id == member.id))

    db.delete(member)
    record_audit_log(
        db,
        action="tenant.member_deleted",
        resource_type="user",
        resource_id=anon_hash,
        details=f"Miembro {deleted_email} eliminado definitivamente del equipo y logs anonimizados.",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"deleted": True, "message": f"Cuenta de {deleted_email} eliminada correctamente."}
