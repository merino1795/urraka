"""Ed25519 Asymmetric Subscription Licensing for Self-Hosted Enterprise Deployments."""

from __future__ import annotations

import base64
import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
)
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import ServerLicenseState

LICENSE_PREFIX = "URK1"


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def get_signing_keypair() -> tuple[Ed25519PrivateKey, Ed25519PublicKey]:
    """Load vendor Ed25519 private key from env (or derive deterministic dev key from SECRET_KEY)."""
    settings = get_settings()
    if settings.license_signing_private_key.strip():
        seed = _b64url_decode(settings.license_signing_private_key.strip())
        priv = Ed25519PrivateKey.from_private_bytes(seed[:32])
        return priv, priv.public_key()

    # Deterministic keypair in dev/demo when explicit keypair isn't set in env
    seed = hashlib.sha256(f"ng-ed25519-vendor:{settings.secret_key}".encode("utf-8")).digest()
    priv = Ed25519PrivateKey.from_private_bytes(seed)
    return priv, priv.public_key()


def get_public_key_b64() -> str:
    settings = get_settings()
    if settings.license_public_key.strip():
        return settings.license_public_key.strip()
    _, pub = get_signing_keypair()
    raw = pub.public_bytes(Encoding.Raw, PublicFormat.Raw)
    return _b64url_encode(raw)


def _load_public_key(pub_b64: str | None = None) -> Ed25519PublicKey:
    raw = _b64url_decode((pub_b64 or get_public_key_b64()).strip())
    return Ed25519PublicKey.from_public_bytes(raw)


def sign_license_payload(payload: dict[str, Any]) -> str:
    """Sign a canonical JSON license payload using vendor Ed25519 private key."""
    priv, _ = get_signing_keypair()
    payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    sig_bytes = priv.sign(payload_bytes)
    return f"{LICENSE_PREFIX}.{_b64url_encode(payload_bytes)}.{_b64url_encode(sig_bytes)}"


@dataclass
class VerifiedLicense:
    valid: bool
    state: str  # active | grace_period | expired | revoked | invalid | missing | demo_mode
    message: str
    payload: dict[str, Any] | None = None
    days_remaining: int = 0


def verify_license_token(token: str, public_key_b64: str | None = None) -> VerifiedLicense:
    """Verify Ed25519 signature & expiration locally (tamper-proof even offline)."""
    cleaned = (token or "").strip()
    if not cleaned:
        return VerifiedLicense(
            valid=False,
            state="missing",
            message="No hay licencia activada en esta instancia Self-Hosted.",
        )

    parts = cleaned.split(".")
    if len(parts) != 3 or parts[0] != LICENSE_PREFIX:
        return VerifiedLicense(
            valid=False,
            state="invalid",
            message="Formato de licencia inválido (debe empezar por URK1.).",
        )

    try:
        payload_bytes = _b64url_decode(parts[1])
        sig_bytes = _b64url_decode(parts[2])
        pub = _load_public_key(public_key_b64)
        pub.verify(sig_bytes, payload_bytes)
        payload = json.loads(payload_bytes.decode("utf-8"))
    except (InvalidSignature, ValueError, json.JSONDecodeError):
        return VerifiedLicense(
            valid=False,
            state="invalid",
            message="Firma criptográfica Ed25519 inválida: la licencia fue manipulada o no pertenece a Urraka.",
        )

    now = datetime.now(timezone.utc)
    expires_at = datetime.fromisoformat(payload["expires_at"])
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    grace_days = int(payload.get("grace_days", 7))
    grace_deadline = expires_at + timedelta(days=grace_days)
    delta_days = (expires_at - now).days

    if now <= expires_at:
        return VerifiedLicense(
            valid=True,
            state="active",
            message=f"Suscripción activa ({payload.get('plan', 'pro').upper()}) para {payload.get('customer_name')}.",
            payload=payload,
            days_remaining=max(0, delta_days),
        )
    if now <= grace_deadline:
        rem_grace = max(0, (grace_deadline - now).days)
        return VerifiedLicense(
            valid=True,
            state="grace_period",
            message=f"Suscripción vencida (en periodo de gracia: {rem_grace} días restantes). Renueva tu licencia.",
            payload=payload,
            days_remaining=0,
        )

    return VerifiedLicense(
        valid=False,
        state="expired",
        message="Suscripción expirada. Instancia en modo solo lectura hasta renovar la licencia.",
        payload=payload,
        days_remaining=0,
    )


def get_effective_license_status(db: Session, *, check_remote: bool = False) -> VerifiedLicense:
    """Evaluate active license for either saas_demo or self_hosted deployment mode."""
    settings = get_settings()
    if settings.deployment_mode != "self_hosted":
        return VerifiedLicense(
            valid=True,
            state="demo_mode",
            message="Instancia en modo SaaS Demo / Servidor de Licencias del proveedor.",
            payload={"mode": "saas_demo", "public_key": get_public_key_b64()},
            days_remaining=999,
        )

    state_row = db.get(ServerLicenseState, "primary")
    token = (state_row.license_token if state_row and state_row.license_token else settings.license_key).strip()
    verified = verify_license_token(token)

    # Check remote revocation cache or perform live online heartbeat against vendor server
    if state_row and state_row.last_online_status == "revoked" and not check_remote:
        return VerifiedLicense(
            valid=False,
            state="revoked",
            message="Licencia revocada remotamente por el proveedor (suscripción cancelada o impago).",
            payload=verified.payload,
            days_remaining=0,
        )

    if verified.valid and check_remote and settings.license_server_url.strip():
        try:
            url = f"{settings.license_server_url.rstrip('/')}/api/v1/licensing/verify"
            with httpx.Client(timeout=6.0) as client:
                r = client.post(
                    url,
                    json={"license_token": token, "instance_version": settings.app_version},
                )
                if r.status_code == 200:
                    remote = r.json()
                    if not state_row:
                        state_row = ServerLicenseState(id="primary", license_token=token)
                        db.add(state_row)
                    state_row.last_online_status = remote.get("status", "active")
                    state_row.last_verified_at = datetime.now(timezone.utc)
                    db.commit()
                    if not remote.get("active", False):
                        return VerifiedLicense(
                            valid=False,
                            state=remote.get("status", "revoked"),
                            message=remote.get("message", "Suscripción revocada o inactiva."),
                            payload=verified.payload,
                            days_remaining=0,
                        )
        except Exception:
            # Offline resilience: trust valid Ed25519 signature until expires_at + grace_days
            pass

    return verified


def enforce_active_subscription(db: Session) -> None:
    """Enforce active subscription on write/AI/report operations when running self_hosted."""
    settings = get_settings()
    if settings.deployment_mode != "self_hosted":
        return
    status_obj = get_effective_license_status(db, check_remote=False)
    if not status_obj.valid:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=f"Suscripción Self-Hosted inactiva ({status_obj.state}): {status_obj.message}",
        )
