"""Subscription Payment Gateway API — Stripe Checkout + HMAC Webhook + Transparent Sandbox Mode."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import BillingInvoice, SAAS_PLANS, Tenant, User
from app.routers.tenant import serialize_tenant
from app.security import get_client_ip, get_current_user, record_audit_log, require_tenant_admin

router = APIRouter(prefix="/api/v1/billing", tags=["Facturación y Pasarela de Pago (Stripe / Sandbox)"])


class CheckoutStartRequest(BaseModel):
    plan: Literal["pro", "enterprise"]


class SandboxConfirmRequest(BaseModel):
    plan: Literal["pro", "enterprise"]
    session_id: str


def _apply_plan_to_tenant(
    db: Session,
    tenant: Tenant,
    plan: str,
    *,
    provider: str,
    session_id: str,
    stripe_customer_id: str = "",
    stripe_subscription_id: str = "",
) -> BillingInvoice:
    cfg = SAAS_PLANS[plan]
    now = datetime.now(timezone.utc)
    period_end = now + timedelta(days=30)

    tenant.plan = plan
    tenant.subscription_status = "active"
    tenant.billing_provider = provider
    tenant.max_audits = int(cfg["max_audits"])
    tenant.max_storage_mb = int(cfg["max_storage_mb"])
    tenant.max_members = int(cfg["max_members"])
    tenant.ai_monthly_quota = int(cfg["ai_monthly_quota"])
    tenant.current_period_end = period_end
    if stripe_customer_id:
        tenant.stripe_customer_id = stripe_customer_id
    if stripe_subscription_id:
        tenant.stripe_subscription_id = stripe_subscription_id

    inv = BillingInvoice(
        tenant_id=tenant.id,
        invoice_number=f"URK-{now.strftime('%Y%m')}-{secrets.token_hex(3).upper()}",
        plan=plan,
        amount_eur=int(cfg["price_eur"]),
        currency="EUR",
        status="paid",
        provider=provider,
        provider_session_id=session_id,
        period_start=now,
        period_end=period_end,
    )
    db.add(inv)
    return inv


@router.get("/plans")
def get_billing_overview(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    stripe_live = bool(settings.stripe_secret_key.strip() and settings.stripe_price_pro.strip())
    invoices = db.scalars(
        select(BillingInvoice)
        .where(BillingInvoice.tenant_id == tenant.id)
        .order_by(BillingInvoice.created_at.desc())
        .limit(20)
    ).all()

    return {
        "gateway_mode": "stripe" if stripe_live else "sandbox",
        "gateway_notice": (
            "Pasarela Stripe Checkout activa (PCI-DSS delegado a Stripe; Urraka nunca almacena tarjetas)."
            if stripe_live
            else "Modo Pasarela Sandbox (sin cargo real): permite simular el flujo de pago completo. "
            "Para cobros reales en producción, configura STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET y STRIPE_PRICE_* en Render."
        ),
        "current_plan": tenant.plan,
        "subscription_status": tenant.subscription_status,
        "billing_provider": tenant.billing_provider,
        "current_period_end": tenant.current_period_end.isoformat() if tenant.current_period_end else None,
        "plans": [
            {
                "id": "free",
                "label": SAAS_PLANS["free"]["label"],
                "price_eur": SAAS_PLANS["free"]["price_eur"],
                "features": [
                    "5 auditorías activas (ENS, ISO 27001, RGPD, NIS2)",
                    "100 MB de evidencias en nube + modo 0-bytes local",
                    "Hasta 5 usuarios en el equipo",
                    "30 operaciones IA / mes + Motor Integrado Nerdix",
                ],
            },
            {
                "id": "pro",
                "label": SAAS_PLANS["pro"]["label"],
                "price_eur": SAAS_PLANS["pro"]["price_eur"],
                "features": [
                    "30 auditorías activas multi-normativa",
                    "2 GB de evidencias + Streaming masivo +55k págs.",
                    "Hasta 20 miembros con RBAC (DPO, Auditor, Viewer)",
                    "300 operaciones IA / mes + Escudo Anti-Phishing y Red",
                ],
            },
            {
                "id": "enterprise",
                "label": SAAS_PLANS["enterprise"]["label"],
                "price_eur": SAAS_PLANS["enterprise"]["price_eur"],
                "features": [
                    "500 auditorías activas + BYOS S3 / MinIO / Agente Local",
                    "50 GB en nube + despliegue Self-Hosted con licencia Ed25519",
                    "Hasta 250 miembros + retención RGPD personalizada",
                    "5.000 operaciones IA / mes + soporte prioritario",
                ],
            },
        ],
        "invoices": [
            {
                "id": i.id,
                "invoice_number": i.invoice_number,
                "plan": i.plan,
                "amount_eur": i.amount_eur,
                "currency": i.currency,
                "status": i.status,
                "provider": i.provider,
                "period_end": i.period_end.isoformat() if i.period_end else None,
                "created_at": i.created_at.isoformat(),
            }
            for i in invoices
        ],
    }


@router.post("/checkout")
def start_checkout_session(
    payload: CheckoutStartRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a real Stripe Checkout Session when Stripe is configured, or a Sandbox session for demos."""
    require_tenant_admin(current_user)
    settings = get_settings()
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    plan_cfg = SAAS_PLANS[payload.plan]
    price_id = settings.stripe_price_pro if payload.plan == "pro" else settings.stripe_price_enterprise

    # 1. Real Stripe Checkout integration (PCI-DSS compliant, zero card data touches Urraka)
    if settings.stripe_secret_key.strip() and price_id.strip():
        base_url = settings.public_app_url.rstrip("/")
        form_data = {
            "mode": "subscription",
            "line_items[0][price]": price_id.strip(),
            "line_items[0][quantity]": "1",
            "success_url": f"{base_url}/?billing=success&plan={payload.plan}",
            "cancel_url": f"{base_url}/?billing=canceled",
            "customer_email": current_user.email,
            "client_reference_id": tenant.id,
            "metadata[tenant_id]": tenant.id,
            "metadata[plan]": payload.plan,
        }
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    "https://api.stripe.com/v1/checkout/sessions",
                    auth=(settings.stripe_secret_key.strip(), ""),
                    data=form_data,
                )
            if resp.status_code >= 400:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Stripe rechazó la sesión de pago ({resp.status_code}). Revisa STRIPE_SECRET_KEY y STRIPE_PRICE_*.",
                )
            data = resp.json()
            return {
                "mode": "stripe",
                "session_id": data.get("id", ""),
                "checkout_url": data.get("url", ""),
                "plan": payload.plan,
                "amount_eur": int(plan_cfg["price_eur"]),
                "message": "Redirigiendo a Stripe Checkout seguro...",
            }
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"No se pudo conectar con la API de Stripe: {exc}",
            )

    # 2. Transparent Sandbox Checkout mode (no real card charged)
    session_id = f"cs_sandbox_{secrets.token_hex(10)}"
    record_audit_log(
        db,
        action="billing.sandbox_checkout_started",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Inicio de checkout sandbox para plan {payload.plan.upper()} ({plan_cfg['price_eur']} EUR/mes)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {
        "mode": "sandbox",
        "session_id": session_id,
        "checkout_url": "",
        "plan": payload.plan,
        "plan_label": str(plan_cfg["label"]),
        "amount_eur": int(plan_cfg["price_eur"]),
        "vat_eur": round(int(plan_cfg["price_eur"]) * 0.21, 2),
        "total_eur": round(int(plan_cfg["price_eur"]) * 1.21, 2),
        "message": (
            "Pasarela en modo Sandbox (sin cargo real). Confirma para simular el webhook de pago y activar el plan."
        ),
    }


@router.post("/sandbox/confirm")
def confirm_sandbox_checkout(
    payload: SandboxConfirmRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Complete a simulated payment in Sandbox mode when Stripe is not configured."""
    require_tenant_admin(current_user)
    settings = get_settings()
    if settings.stripe_secret_key.strip() and settings.stripe_price_pro.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Stripe Live está activo: las suscripciones deben confirmarse vía webhook firmado de Stripe.",
        )

    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    inv = _apply_plan_to_tenant(
        db,
        tenant,
        payload.plan,
        provider="sandbox",
        session_id=payload.session_id,
    )
    record_audit_log(
        db,
        action="billing.subscription_activated",
        resource_type="billing_invoice",
        resource_id=inv.id,
        details=f"Suscripción {payload.plan.upper()} activada (Sandbox, factura {inv.invoice_number}, {inv.amount_eur} EUR)",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return {
        "activated": True,
        "invoice_number": inv.invoice_number,
        "tenant": serialize_tenant(db, tenant),
    }


@router.post("/cancel")
def cancel_subscription(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Downgrade organization back to Starter Free plan."""
    require_tenant_admin(current_user)
    tenant = db.get(Tenant, current_user.tenant_id)
    if not tenant:
        raise HTTPException(status_code=404, detail="Workspace no encontrado.")

    free_cfg = SAAS_PLANS["free"]
    tenant.plan = "free"
    tenant.subscription_status = "canceled"
    tenant.max_audits = int(free_cfg["max_audits"])
    tenant.max_storage_mb = int(free_cfg["max_storage_mb"])
    tenant.max_members = int(free_cfg["max_members"])
    tenant.ai_monthly_quota = int(free_cfg["ai_monthly_quota"])
    tenant.current_period_end = None

    record_audit_log(
        db,
        action="billing.subscription_canceled",
        resource_type="tenant",
        resource_id=tenant.id,
        details="Suscripción de pago cancelada; cuenta revertida a Starter Free.",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return {"canceled": True, "tenant": serialize_tenant(db, tenant)}


@router.post("/webhook/stripe")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
    db: Session = Depends(get_db),
):
    """Verify HMAC-SHA256 Stripe-Signature and synchronize subscription state automatically."""
    settings = get_settings()
    secret = settings.stripe_webhook_secret.strip()
    if not secret:
        raise HTTPException(status_code=503, detail="STRIPE_WEBHOOK_SECRET no configurado en el servidor.")

    raw_body = await request.body()
    if not stripe_signature:
        raise HTTPException(status_code=400, detail="Falta cabecera Stripe-Signature.")

    parts = dict(item.split("=", 1) for item in stripe_signature.split(",") if "=" in item)
    ts = parts.get("t", "")
    v1 = parts.get("v1", "")
    expected = hmac.new(secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw_body, hashlib.sha256).hexdigest()
    if not v1 or not hmac.compare_digest(expected, v1):
        raise HTTPException(status_code=400, detail="Firma Stripe-Signature inválida.")

    event = json.loads(raw_body.decode("utf-8"))
    ev_type = event.get("type", "")
    obj = (event.get("data") or {}).get("object") or {}

    if ev_type == "checkout.session.completed":
        meta = obj.get("metadata") or {}
        tenant_id = meta.get("tenant_id") or obj.get("client_reference_id")
        plan = meta.get("plan", "pro")
        tenant = db.get(Tenant, tenant_id) if tenant_id else None
        if tenant and plan in {"pro", "enterprise"}:
            _apply_plan_to_tenant(
                db,
                tenant,
                plan,
                provider="stripe",
                session_id=str(obj.get("id", "")),
                stripe_customer_id=str(obj.get("customer", "")),
                stripe_subscription_id=str(obj.get("subscription", "")),
            )
            db.commit()
    elif ev_type == "invoice.payment_failed":
        sub_id = str(obj.get("subscription", ""))
        tenant = db.scalar(select(Tenant).where(Tenant.stripe_subscription_id == sub_id)) if sub_id else None
        if tenant:
            tenant.subscription_status = "past_due"
            db.commit()
    elif ev_type == "customer.subscription.deleted":
        sub_id = str(obj.get("id", ""))
        tenant = db.scalar(select(Tenant).where(Tenant.stripe_subscription_id == sub_id)) if sub_id else None
        if tenant:
            free_cfg = SAAS_PLANS["free"]
            tenant.plan = "free"
            tenant.subscription_status = "canceled"
            tenant.max_audits = int(free_cfg["max_audits"])
            tenant.max_storage_mb = int(free_cfg["max_storage_mb"])
            tenant.max_members = int(free_cfg["max_members"])
            tenant.ai_monthly_quota = int(free_cfg["ai_monthly_quota"])
            db.commit()

    return {"received": True, "event_type": ev_type}
