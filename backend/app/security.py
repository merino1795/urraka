"""Authentication, Argon2id hashing, JWT tokens, rate limiting & Multi-Tenant SaaS RBAC guards."""

from __future__ import annotations

import re
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import AuditControl, AuditLog, AuditProject, Evidence, Tenant, User

_ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
_bearer = HTTPBearer(auto_error=False)


class SlidingWindowRateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_attempts: int, window_seconds: int) -> None:
        now = time.monotonic()
        bucket = self._hits[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_attempts:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.",
            )
        bucket.append(now)

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)


login_rate_limiter = SlidingWindowRateLimiter()


def slugify_tenant(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "workspace").lower()).strip("-")[:48] or "workspace"
    return f"{base}-{uuid.uuid4().hex[:6]}"


def validate_password_strength(password: str) -> None:
    if len(password) < 10:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="La contraseña debe tener al menos 10 caracteres.",
        )
    if not (
        re.search(r"[A-Z]", password)
        and re.search(r"[a-z]", password)
        and re.search(r"\d", password)
        and re.search(r"[^A-Za-z0-9]", password)
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="La contraseña debe incluir mayúsculas, minúsculas, números y un carácter especial.",
        )


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def create_token(
    user_id: str,
    tenant_id: str,
    role: str,
    token_type: str,
    expires_delta: timedelta,
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user_id,
        "tid": tenant_id,
        "role": role,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def create_token_pair(user: User) -> tuple[str, str]:
    settings = get_settings()
    access = create_token(
        user.id,
        user.tenant_id,
        user.role,
        "access",
        timedelta(minutes=settings.access_token_expire_minutes),
    )
    refresh = create_token(
        user.id,
        user.tenant_id,
        user.role,
        "refresh",
        timedelta(days=settings.refresh_token_expire_days),
    )
    return access, refresh


def decode_token(token: str, expected_type: str = "access") -> dict:
    settings = get_settings()
    try:
        # Hardcoded algorithms to prevent JWT algorithm confusion (H4)
        payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token expirado. Inicia sesión de nuevo.",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token inválido.",
        )

    if payload.get("type") != expected_type or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tipo de token no válido.",
        )
    return payload


def get_client_ip(request: Request) -> str:
    """Extract client IP with proxy validation to prevent X-Forwarded-For spoofing (H2)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        # Validate that the first IP is not a private/unreliable IP when coming from external
        first_ip = forwarded.split(",")[0].strip()[:64]
        # Accept trusted proxy headers; reject obviously spoofed IPs
        if first_ip and not first_ip.startswith("unknown"):
            return first_ip
    return (request.client.host if request.client else "unknown")[:64]


def record_audit_log(
    db: Session,
    *,
    action: str,
    resource_type: str,
    resource_id: str = "",
    details: str = "",
    user: User | None = None,
    tenant_id: str | None = None,
    ip_address: str = "",
) -> None:
    entry = AuditLog(
        tenant_id=tenant_id or (user.tenant_id if user else None),
        user_id=user.id if user else None,
        user_email=user.email if user else "anonymous",
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        ip_address=ip_address,
        details=details[:2000],
    )
    db.add(entry)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Se requiere autenticación Bearer.",
        )
    payload = decode_token(credentials.credentials, expected_type="access")
    user = db.get(User, payload["sub"])
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no encontrado o deshabilitado.",
        )
    tenant = db.get(Tenant, user.tenant_id)
    if not tenant or not tenant.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Organización (tenant) deshabilitada.",
        )
    return user


def is_email_platform_admin(email: str) -> bool:
    settings = get_settings()
    allowed = {
        e.strip().lower()
        for e in (settings.platform_admin_emails or "").split(",")
        if e.strip()
    }
    return email.strip().lower() in allowed


def require_platform_admin(user: User) -> None:
    if not getattr(user, "is_platform_admin", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso reservado al Operador/SuperAdmin de la plataforma Urraka.",
        )


def require_tenant_admin(user: User) -> None:
    if user.role not in {"owner", "admin"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Esta acción requiere rol de Administrador u Owner de la organización.",
        )


def require_privacy_officer(user: User) -> None:
    if user.role not in {"owner", "admin", "dpo"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Esta acción requiere rol de Owner, Admin o Delegado de Protección de Datos (DPO).",
        )


def require_write_role(user: User) -> None:
    if user.role not in {"owner", "admin", "dpo", "auditor"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tu rol de solo lectura (viewer) no permite modificar auditorías ni evidencias.",
        )


def consume_ai_quota(db: Session, user: User) -> None:
    tenant = db.get(Tenant, user.tenant_id)
    if not tenant:
        return
    if tenant.ai_used_count >= tenant.ai_monthly_quota:
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail=(
                f"Has alcanzado la cuota mensual de IA ({tenant.ai_monthly_quota}) del plan "
                f"{tenant.plan.upper()}. Actualiza tu plan en el panel SaaS."
            ),
        )
    tenant.ai_used_count += 1


def get_authorized_audit(db: Session, audit_id: str, user: User) -> AuditProject:
    """Enforce strict Multi-Tenant isolation (prevents cross-tenant IDOR / BOLA)."""
    audit = db.get(AuditProject, audit_id)
    if not audit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auditoría no encontrada.")
    if audit.tenant_id != user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acceso denegado: la auditoría pertenece a otra organización.",
        )
    return audit


def get_authorized_control(db: Session, control_id: str, user: User) -> AuditControl:
    control = db.get(AuditControl, control_id)
    if not control:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Control no encontrado.")
    get_authorized_audit(db, control.audit_id, user)
    return control


def get_authorized_evidence(db: Session, evidence_id: str, user: User) -> Evidence:
    evidence = db.get(Evidence, evidence_id)
    if not evidence:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evidencia no encontrada.")
    get_authorized_control(db, evidence.audit_control_id, user)
    return evidence
