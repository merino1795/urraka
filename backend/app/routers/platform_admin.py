"""Platform SuperAdmin API — Zero-Access Privacy Wall (ONLY subscriptions & resource metering, NEVER client audit data)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AuditControl,
    AuditProject,
    BillingInvoice,
    DocumentAnalysis,
    Evidence,
    SAAS_PLANS,
    Tenant,
    TenantStorageConfig,
    User,
)
from app.routers.privacy import purge_tenant_data
from app.security import get_client_ip, get_current_user, record_audit_log, require_platform_admin

router = APIRouter(prefix="/api/v1/platform-admin", tags=["SuperAdmin Plataforma Urraka (Zero-Access)"])


class AdminTenantSubscriptionUpdate(BaseModel):
    plan: Literal["free", "pro", "enterprise"] | None = None
    subscription_status: Literal["active", "trialing", "past_due", "canceled"] | None = None
    is_active: bool | None = None


@router.get("/overview")
def platform_overview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return strictly aggregated subscription & resource usage metrics across all client tenants.

    PRIVACY WALL GUARANTEE:
    - Never queries or returns audit names, findings, evidences, emails, or client content.
    - Only numeric resource counters and billing/subscription status are exposed.
    """
    require_platform_admin(current_user)

    tenants = db.scalars(select(Tenant).order_by(Tenant.created_at.desc())).all()
    rows: list[dict] = []

    total_mrr = 0
    active_paid = 0
    total_audits = 0
    total_evidences = 0
    total_storage_mb = 0.0
    total_ai_calls = 0
    total_massive = 0

    for t in tenants:
        audits_used = (
            db.scalar(select(func.count()).select_from(AuditProject).where(AuditProject.tenant_id == t.id))
            or 0
        )
        members_used = (
            db.scalar(select(func.count()).select_from(User).where(User.tenant_id == t.id, User.is_active.is_(True)))
            or 0
        )
        ev_count = (
            db.scalar(
                select(func.count())
                .select_from(Evidence)
                .join(AuditControl, Evidence.audit_control_id == AuditControl.id)
                .join(AuditProject, AuditControl.audit_id == AuditProject.id)
                .where(AuditProject.tenant_id == t.id)
            )
            or 0
        )
        storage_bytes = (
            db.scalar(
                select(func.coalesce(func.sum(Evidence.size_bytes), 0))
                .join(AuditControl, Evidence.audit_control_id == AuditControl.id)
                .join(AuditProject, AuditControl.audit_id == AuditProject.id)
                .where(AuditProject.tenant_id == t.id)
            )
            or 0
        )
        massive_count = (
            db.scalar(select(func.count()).select_from(DocumentAnalysis).where(DocumentAnalysis.tenant_id == t.id))
            or 0
        )
        st_cfg = db.scalar(select(TenantStorageConfig).where(TenantStorageConfig.tenant_id == t.id))
        paid_invoices_eur = (
            db.scalar(
                select(func.coalesce(func.sum(BillingInvoice.amount_eur), 0)).where(
                    BillingInvoice.tenant_id == t.id, BillingInvoice.status == "paid"
                )
            )
            or 0
        )

        storage_mb = round(storage_bytes / (1024 * 1024), 2)
        plan_info = SAAS_PLANS.get(t.plan, SAAS_PLANS["free"])
        plan_price = int(plan_info.get("price_eur", 0))

        if t.plan != "free" and t.subscription_status == "active" and t.is_active:
            total_mrr += plan_price
            active_paid += 1

        total_audits += audits_used
        total_evidences += ev_count
        total_storage_mb += storage_mb
        total_ai_calls += t.ai_used_count
        total_massive += massive_count

        rows.append(
            {
                "tenant_id": t.id,
                "organization_name": t.name,
                "slug": t.slug,
                "plan": t.plan,
                "plan_label": str(plan_info["label"]),
                "monthly_price_eur": plan_price,
                "subscription_status": t.subscription_status,
                "billing_provider": t.billing_provider,
                "current_period_end": t.current_period_end.isoformat() if t.current_period_end else None,
                "is_active": t.is_active,
                "storage_mode": st_cfg.mode if st_cfg else "saas_cloud",
                "total_billed_eur": int(paid_invoices_eur),
                "resources": {
                    "audits_used": audits_used,
                    "max_audits": t.max_audits,
                    "members_used": members_used,
                    "max_members": t.max_members,
                    "evidences_count": ev_count,
                    "storage_used_mb": storage_mb,
                    "max_storage_mb": t.max_storage_mb,
                    "ai_used_count": t.ai_used_count,
                    "ai_monthly_quota": t.ai_monthly_quota,
                    "massive_analyses_count": massive_count,
                },
                "created_at": t.created_at.isoformat(),
            }
        )

    return {
        "privacy_wall_guarantee": (
            "Aislamiento estricto Zero-Access: el SuperAdmin de Urraka únicamente consulta "
            "estado de suscripción, facturación y métricas numéricas de uso de recursos. "
            "No tiene acceso a auditorías, evidencias, archivos ni datos personales de ningún cliente."
        ),
        "summary": {
            "total_tenants": len(tenants),
            "active_paid_subscriptions": active_paid,
            "estimated_mrr_eur": total_mrr,
            "total_audits_count": total_audits,
            "total_evidences_count": total_evidences,
            "total_storage_mb": round(total_storage_mb, 2),
            "total_ai_calls": total_ai_calls,
            "total_massive_analyses": total_massive,
        },
        "tenants": rows,
    }


@router.patch("/tenants/{tenant_id}/subscription")
def update_client_subscription(
    tenant_id: str,
    payload: AdminTenantSubscriptionUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Platform operator control: adjust client plan, subscription status or suspend for non-payment."""
    require_platform_admin(current_user)
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organización cliente no encontrada.")

    changes: list[str] = []
    if payload.plan is not None:
        cfg = SAAS_PLANS[payload.plan]
        tenant.plan = payload.plan
        tenant.max_audits = int(cfg["max_audits"])
        tenant.max_storage_mb = int(cfg["max_storage_mb"])
        tenant.max_members = int(cfg["max_members"])
        tenant.ai_monthly_quota = int(cfg["ai_monthly_quota"])
        if payload.plan != "free" and not tenant.current_period_end:
            tenant.current_period_end = datetime.now(timezone.utc) + timedelta(days=30)
        changes.append(f"plan={payload.plan}")

    if payload.subscription_status is not None:
        tenant.subscription_status = payload.subscription_status
        changes.append(f"subscription_status={payload.subscription_status}")

    if payload.is_active is not None:
        tenant.is_active = payload.is_active
        changes.append(f"is_active={payload.is_active}")

    record_audit_log(
        db,
        action="platform_admin.subscription_updated",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Operador Urraka actualizó suscripción de '{tenant.name}': {', '.join(changes)}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {
        "tenant_id": tenant.id,
        "plan": tenant.plan,
        "subscription_status": tenant.subscription_status,
        "is_active": tenant.is_active,
        "message": f"Suscripción de '{tenant.name}' actualizada correctamente.",
    }


@router.delete("/tenants/{tenant_id}")
def delete_client_tenant(
    tenant_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Platform operator control: permanently delete a client organization and all its accounts/data."""
    require_platform_admin(current_user)
    tenant = db.get(Tenant, tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Organización cliente no encontrada.")
    if tenant.id == current_user.tenant_id:
        raise HTTPException(
            status_code=400,
            detail="No puedes eliminar la organización a la que pertenece tu propia cuenta de Operador.",
        )

    has_platform_admin = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.tenant_id == tenant.id, User.is_platform_admin.is_(True))
    ) or 0
    if has_platform_admin > 0:
        raise HTTPException(
            status_code=400,
            detail="Esta organización contiene una cuenta de Operador SuperAdmin y no puede borrarse desde aquí.",
        )

    org_name = tenant.name
    org_slug = tenant.slug
    users_deleted = purge_tenant_data(db, tenant)

    record_audit_log(
        db,
        action="platform_admin.tenant_deleted",
        resource_type="tenant",
        resource_id=tenant_id,
        details=f"Operador Urraka eliminó definitivamente la organización '{org_name}' ({org_slug}, {users_deleted} usuario(s)).",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {
        "deleted": True,
        "tenant_id": tenant_id,
        "users_deleted": users_deleted,
        "message": f"Organización «{org_name}» y sus {users_deleted} cuenta(s) eliminadas permanentemente.",
    }
