"""Authentication, Argon2id hashing, JWT tokens, rate limiting & Multi-Tenant SaaS RBAC guards."""

from __future__ import annotations

import hashlib
import ipaddress
import logging
import math
import re
import time
import uuid
from collections import Counter, defaultdict, deque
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

logger = logging.getLogger("urraka.security")

_ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
_bearer = HTTPBearer(auto_error=False)

COMMON_WEAK_PASSWORDS = {
    "password123!",
    "password1234!",
    "qwerty12345!",
    "admin123456!",
    "welcome1234!",
    "changeme123!",
    "abc12345678!",
    "1234567890aa!",
    "urraka12345!",
}

# Bounded in-memory JTI revocation list (jti -> exp_unix_ts) for logout & refresh rotation
_revoked_jtis: dict[str, float] = {}
_MAX_REVOKED_JTIS = 50_000


def _prune_revoked_jtis(now_ts: float) -> None:
    if len(_revoked_jtis) < 1000:
        return
    expired = [k for k, exp in _revoked_jtis.items() if exp <= now_ts]
    for k in expired:
        _revoked_jtis.pop(k, None)
    if len(_revoked_jtis) > _MAX_REVOKED_JTIS:
        for k in list(_revoked_jtis.keys())[: len(_revoked_jtis) - _MAX_REVOKED_JTIS]:
            _revoked_jtis.pop(k, None)


def revoke_token_jti(jti: str, exp_ts: float | int) -> None:
    if not jti:
        return
    now_ts = time.time()
    _prune_revoked_jtis(now_ts)
    _revoked_jtis[jti] = float(exp_ts)


def is_token_jti_revoked(jti: str) -> bool:
    if not jti:
        return False
    exp = _revoked_jtis.get(jti)
    if exp is None:
        return False
    if exp <= time.time():
        _revoked_jtis.pop(jti, None)
        return False
    return True


def password_version_hash(password_hash: str) -> str:
    """Short non-reversible fingerprint of the user's current password hash to invalidate old tokens on password change."""
    return hashlib.sha256((password_hash or "").encode("utf-8")).hexdigest()[:12]


class SlidingWindowRateLimiter:
    _MAX_BUCKETS = 20_000

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def _prune_stale_buckets(self, now: float, window_seconds: int) -> None:
        if len(self._hits) <= self._MAX_BUCKETS:
            return
        cutoff = now - window_seconds
        stale = [k for k, q in self._hits.items() if not q or q[-1] < cutoff]
        for k in stale:
            self._hits.pop(k, None)

    def check(self, key: str, max_attempts: int, window_seconds: int) -> int:
        """Record a hit and raise 429 when limit exceeded. Returns remaining attempts."""
        now = time.monotonic()
        self._prune_stale_buckets(now, window_seconds)
        bucket = self._hits[key]
        cutoff = now - window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= max_attempts:
            retry_after = max(1, int(window_seconds - (now - bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.",
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(max_attempts),
                    "X-RateLimit-Remaining": "0",
                },
            )
        bucket.append(now)
        return max(0, max_attempts - len(bucket))

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)


login_rate_limiter = SlidingWindowRateLimiter()


def slugify_tenant(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", (name or "workspace").lower()).strip("-")[:48] or "workspace"
    return f"{base}-{uuid.uuid4().hex[:6]}"


def _shannon_entropy(text: str) -> float:
    if not text:
        return 0.0
    counts = Counter(text)
    length = len(text)
    return -sum((c / length) * math.log2(c / length) for c in counts.values())


def validate_password_strength(password: str) -> None:
    if len(password) < 12:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="La contraseña debe tener al menos 12 caracteres.",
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
    if password.lower() in COMMON_WEAK_PASSWORDS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Esa contraseña es demasiado común. Elige una contraseña única y más segura.",
        )
    if _shannon_entropy(password) < 2.8:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="La contraseña tiene muy baja variedad de caracteres (evita repeticiones simples).",
        )


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, plain_password)
    except VerifyMismatchError:
        return False
    except Exception as exc:
        logger.warning("Error inesperado verificando hash Argon2id: %s", type(exc).__name__)
        return False


def create_token(
    user_id: str,
    tenant_id: str,
    role: str,
    token_type: str,
    expires_delta: timedelta,
    *,
    password_ver: str = "",
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload: dict[str, object] = {
        "sub": user_id,
        "tid": tenant_id,
        "role": role,
        "type": token_type,
        "jti": uuid.uuid4().hex,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    if password_ver:
        payload["pvh"] = password_ver
    # Hardcoded HS256 to prevent algorithm confusion (H4)
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def create_token_pair(user: User) -> tuple[str, str]:
    settings = get_settings()
    pvh = password_version_hash(user.password_hash)
    access = create_token(
        user.id,
        user.tenant_id,
        user.role,
        "access",
        timedelta(minutes=settings.access_token_expire_minutes),
        password_ver=pvh,
    )
    refresh = create_token(
        user.id,
        user.tenant_id,
        user.role,
        "refresh",
        timedelta(days=settings.refresh_token_expire_days),
        password_ver=pvh,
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
    if is_token_jti_revoked(str(payload.get("jti") or "")):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesión cerrada o token revocado. Inicia sesión de nuevo.",
        )
    return payload


def _is_trusted_proxy(peer_ip: str) -> bool:
    if not peer_ip:
        return False
    try:
        addr = ipaddress.ip_address(peer_ip)
    except ValueError:
        return False
    settings = get_settings()
    for entry in (settings.trusted_proxies or "").split(","):
        token = entry.strip()
        if not token:
            continue
        try:
            if "/" in token:
                if addr in ipaddress.ip_network(token, strict=False):
                    return True
            elif addr == ipaddress.ip_address(token):
                return True
        except ValueError:
            continue
    return False


def get_client_ip(request: Request) -> str:
    """Extract client IP only trusting X-Forwarded-For from configured trusted proxies (H2)."""
    peer_host = (request.client.host if request.client else "") or ""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded and _is_trusted_proxy(peer_host):
        candidates = [part.strip() for part in forwarded.split(",") if part.strip()]
        # Walk from right to left to find the first IP that is not a trusted proxy
        for raw_ip in reversed(candidates):
            try:
                parsed = ipaddress.ip_address(raw_ip)
                if not _is_trusted_proxy(str(parsed)):
                    return str(parsed)[:64]
            except ValueError:
                continue
        # If every hop in X-Forwarded-For is a valid trusted/private IP, accept the leftmost valid IP
        for raw_ip in candidates:
            try:
                return str(ipaddress.ip_address(raw_ip))[:64]
            except ValueError:
                continue
    return (peer_host or "unknown")[:64]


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
    token_pvh = payload.get("pvh")
    if token_pvh and token_pvh != password_version_hash(user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tu sesión ha caducado tras un cambio de contraseña. Inicia sesión de nuevo.",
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
