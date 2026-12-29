"""Subscription Licensing API: Vendor License Server (saas_demo) & Self-Hosted Activation/Verification."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.licensing import (
    get_effective_license_status,
    get_public_key_b64,
    sign_license_payload,
    verify_license_token,
)
from app.models import IssuedLicense, ServerLicenseState, User, new_uuid
from app.security import get_client_ip, get_current_user, record_audit_log, require_tenant_admin

router = APIRouter(prefix="/api/v1/licensing", tags=["Licenciamiento Self-Hosted y Suscripciones"])


class IssueLicenseRequest(BaseModel):
    customer_name: str = Field(min_length=2, max_length=180)
    customer_email: EmailStr
    plan: Literal["trial", "pro", "enterprise"] = "pro"
    duration_days: int = Field(default=365, ge=1, le=1825)
    max_users: int = Field(default=25, ge=1, le=5000)
    max_audits: int = Field(default=100, ge=1, le=5000)
    grace_days: int = Field(default=7, ge=0, le=30)


class RenewLicenseRequest(BaseModel):
    extra_days: int = Field(default=365, ge=1, le=1825)


class ActivateLicenseRequest(BaseModel):
    license_token: str = Field(min_length=20)


class VerifyHeartbeatRequest(BaseModel):
    license_token: str = Field(min_length=20)
    instance_version: str = Field(default="2.0.0", max_length=32)


class IssuedLicenseOut(BaseModel):
    id: str
    customer_name: str
    customer_email: str
    plan: str
    max_users: int
    max_audits: int
    grace_days: int
    status: str
    license_token: str
    expires_at: datetime
    last_heartbeat_at: datetime | None = None
    last_heartbeat_ip: str = ""
    last_instance_version: str = ""
    created_at: datetime


def _serialize_issued(lic: IssuedLicense) -> IssuedLicenseOut:
    return IssuedLicenseOut(
        id=lic.id,
        customer_name=lic.customer_name,
        customer_email=lic.customer_email,
        plan=lic.plan,
        max_users=lic.max_users,
        max_audits=lic.max_audits,
        grace_days=lic.grace_days,
        status=lic.status,
        license_token=lic.license_token,
        expires_at=lic.expires_at,
        last_heartbeat_at=lic.last_heartbeat_at,
        last_heartbeat_ip=lic.last_heartbeat_ip,
        last_instance_version=lic.last_instance_version,
        created_at=lic.created_at,
    )


@router.get("/status")
def license_status(
    check_remote: bool = False,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    st = get_effective_license_status(db, check_remote=check_remote)
    return {
        "deployment_mode": settings.deployment_mode,
        "valid": st.valid,
        "state": st.state,
        "message": st.message,
        "days_remaining": st.days_remaining,
        "payload": st.payload,
        "vendor_public_key": get_public_key_b64(),
    }


@router.post("/issue", response_model=IssuedLicenseOut, status_code=status.HTTP_201_CREATED)
def issue_client_license(
    payload: IssueLicenseRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Vendor SaaS endpoint: sign an Ed25519 subscription license for a Self-Hosted client."""
    require_tenant_admin(current_user)
    lic_id = new_uuid()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=payload.duration_days)

    claims = {
        "license_id": lic_id,
        "customer_name": payload.customer_name.strip(),
        "customer_email": payload.customer_email.lower().strip(),
        "plan": payload.plan,
        "max_users": payload.max_users,
        "max_audits": payload.max_audits,
        "grace_days": payload.grace_days,
        "features": ["byoai", "massive_analyzer", "sovereign_storage", "pdf_docx", "mobile_api"],
        "issued_at": now.isoformat(),
        "expires_at": expires_at.isoformat(),
    }
    token = sign_license_payload(claims)

    rec = IssuedLicense(
        id=lic_id,
        issued_by_tenant_id=current_user.tenant_id,
        customer_name=claims["customer_name"],
        customer_email=claims["customer_email"],
        plan=payload.plan,
        max_users=payload.max_users,
        max_audits=payload.max_audits,
        grace_days=payload.grace_days,
        status="active",
        license_token=token,
        expires_at=expires_at,
    )
    db.add(rec)
    record_audit_log(
        db,
        action="licensing.issued",
        resource_type="issued_license",
        resource_id=lic_id,
        details=f"Licencia Ed25519 ({payload.plan.upper()}, {payload.duration_days}d) emitida para {rec.customer_name}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_issued(rec)


@router.get("/issued", response_model=list[IssuedLicenseOut])
def list_issued_licenses(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_tenant_admin(current_user)
    rows = db.scalars(
        select(IssuedLicense)
        .where(IssuedLicense.issued_by_tenant_id == current_user.tenant_id)
        .order_by(IssuedLicense.created_at.desc())
    ).all()
    return [_serialize_issued(r) for r in rows]


@router.post("/{license_id}/revoke", response_model=IssuedLicenseOut)
def revoke_license(
    license_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Immediately revoke a client's Self-Hosted subscription (e.g., non-payment / cancellation)."""
    require_tenant_admin(current_user)
    rec = db.get(IssuedLicense, license_id)
    if not rec or rec.issued_by_tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Licencia no encontrada.")
    rec.status = "revoked"
    record_audit_log(
        db,
        action="licensing.revoked",
        resource_type="issued_license",
        resource_id=rec.id,
        details=f"Licencia revocada para {rec.customer_name}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_issued(rec)


@router.post("/{license_id}/renew", response_model=IssuedLicenseOut)
def renew_license(
    license_id: str,
    payload: RenewLicenseRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Extend a client's subscription and re-sign an updated Ed25519 license token."""
    require_tenant_admin(current_user)
    rec = db.get(IssuedLicense, license_id)
    if not rec or rec.issued_by_tenant_id != current_user.tenant_id:
        raise HTTPException(status_code=404, detail="Licencia no encontrada.")

    now = datetime.now(timezone.utc)
    base_exp = rec.expires_at if rec.expires_at.tzinfo else rec.expires_at.replace(tzinfo=timezone.utc)
    new_exp = max(now, base_exp) + timedelta(days=payload.extra_days)
    claims = {
        "license_id": rec.id,
        "customer_name": rec.customer_name,
        "customer_email": rec.customer_email,
        "plan": rec.plan,
        "max_users": rec.max_users,
        "max_audits": rec.max_audits,
        "grace_days": rec.grace_days,
        "features": ["byoai", "massive_analyzer", "sovereign_storage", "pdf_docx", "mobile_api"],
        "issued_at": now.isoformat(),
        "expires_at": new_exp.isoformat(),
    }
    rec.expires_at = new_exp
    rec.status = "active"
    rec.license_token = sign_license_payload(claims)

    record_audit_log(
        db,
        action="licensing.renewed",
        resource_type="issued_license",
        resource_id=rec.id,
        details=f"Licencia renovada +{payload.extra_days} días para {rec.customer_name}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(rec)
    return _serialize_issued(rec)


@router.post("/verify")
def verify_self_hosted_heartbeat(
    payload: VerifyHeartbeatRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Public heartbeat endpoint called by client Self-Hosted servers to verify subscription status."""
    verified = verify_license_token(payload.license_token)
    if not verified.valid or not verified.payload:
        return {
            "active": False,
            "status": verified.state,
            "message": verified.message,
        }

    lic_id = verified.payload.get("license_id", "")
    rec = db.get(IssuedLicense, lic_id) if lic_id else None
    if rec:
        rec.last_heartbeat_at = datetime.now(timezone.utc)
        rec.last_heartbeat_ip = get_client_ip(request)
        rec.last_instance_version = payload.instance_version
        db.commit()

        if rec.status == "revoked":
            return {
                "active": False,
                "status": "revoked",
                "message": "Suscripción revocada por el proveedor.",
            }

    return {
        "active": True,
        "status": verified.state,
        "days_remaining": verified.days_remaining,
        "plan": verified.payload.get("plan"),
        "customer_name": verified.payload.get("customer_name"),
        "message": verified.message,
    }


@router.post("/activate")
def activate_self_hosted_license(
    payload: ActivateLicenseRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Client Self-Hosted endpoint: activate or update the server's Ed25519 license key."""
    require_tenant_admin(current_user)
    verified = verify_license_token(payload.license_token)
    if not verified.valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=verified.message)

    state_row = db.get(ServerLicenseState, "primary")
    if not state_row:
        state_row = ServerLicenseState(id="primary")
        db.add(state_row)
    state_row.license_token = payload.license_token.strip()
    state_row.last_online_status = verified.state
    state_row.last_verified_at = datetime.now(timezone.utc)

    record_audit_log(
        db,
        action="licensing.activated",
        resource_type="server_license",
        resource_id=verified.payload.get("license_id", "") if verified.payload else "",
        details=f"Licencia Self-Hosted activada: {verified.message}",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {
        "activated": True,
        "state": verified.state,
        "days_remaining": verified.days_remaining,
        "payload": verified.payload,
        "message": verified.message,
    }
