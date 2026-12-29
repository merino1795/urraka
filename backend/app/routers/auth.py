"""Authentication, Email Verification, RFC 6238 2FA/MFA (TOTP + QR + Recovery Codes) & Profile."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.crypto_utils import decrypt_secret, encrypt_secret
from app.database import get_db
from app.mailer import send_transactional_email
from app.mfa_totp import (
    build_otpauth_uri,
    build_qr_svg_data_uri,
    generate_email_verification_code,
    generate_recovery_codes,
    generate_totp_secret,
    hash_code,
    verify_totp_code,
)
from app.models import PrivacyConsent, SAAS_PLANS, Tenant, User
from app.schemas import (
    MFACodeRequest,
    MFADisableRequest,
    MFAEnableOut,
    MFALoginVerifyRequest,
    MFASetupOut,
    PasswordChangeRequest,
    RefreshRequest,
    TokenPair,
    UserLogin,
    UserOut,
    UserRegister,
    VerifyEmailRequest,
)
from app.security import (
    create_token,
    create_token_pair,
    decode_token,
    get_client_ip,
    get_current_user,
    hash_password,
    is_email_platform_admin,
    login_rate_limiter,
    record_audit_log,
    slugify_tenant,
    validate_password_strength,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Autenticación, Verificación de Correo y 2FA"])


def _issue_verification_code(user: User) -> tuple[str, dict]:
    code = generate_email_verification_code()
    user.email_verified = False
    user.verification_code_hash = hash_code(code)
    user.verification_expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    delivery = send_transactional_email(
        to_email=user.email,
        subject="Verifica tu cuenta en Urraka (Código de verificación)",
        body_text=(
            f"Hola {user.full_name},\n\n"
            f"Tu código de verificación de correo para Urraka es: {code}\n"
            f"Caduca en 15 minutos.\n\n"
            f"Si no has solicitado esta cuenta, ignora este correo.\n"
            f"— Equipo Urraka · Soporte: {get_settings().support_email}"
        ),
    )
    return code, delivery


def _verify_mfa_or_recovery(user: User, code: str) -> bool:
    secret = decrypt_secret(user.mfa_secret_encrypted)
    if secret and verify_totp_code(secret, code):
        return True

    # Fallback: single-use recovery code
    stored_hashes: list[str] = json.loads(user.mfa_recovery_codes_json or "[]")
    candidate_hash = hash_code(code)
    if candidate_hash in stored_hashes:
        stored_hashes.remove(candidate_hash)
        user.mfa_recovery_codes_json = json.dumps(stored_hashes)
        return True
    return False


@router.post("/register", response_model=TokenPair, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    validate_password_strength(payload.password)

    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ya existe una cuenta registrada con ese correo electrónico.",
        )

    org_name = (payload.organization.strip() or f"Workspace de {payload.full_name.strip()}")[:160]
    free_cfg = SAAS_PLANS["free"]
    tenant = Tenant(
        name=org_name,
        slug=slugify_tenant(org_name),
        plan="free",
        max_audits=int(free_cfg["max_audits"]),
        max_storage_mb=int(free_cfg["max_storage_mb"]),
        max_members=int(free_cfg["max_members"]),
        ai_monthly_quota=int(free_cfg["ai_monthly_quota"]),
    )
    db.add(tenant)
    db.flush()

    user = User(
        tenant_id=tenant.id,
        email=email,
        full_name=payload.full_name.strip(),
        organization=org_name,
        role="owner",
        is_platform_admin=is_email_platform_admin(email),
        password_hash=hash_password(payload.password),
    )
    ver_code, delivery = _issue_verification_code(user)
    db.add(user)
    db.flush()

    db.add(
        PrivacyConsent(
            user_id=user.id,
            purpose="core_service",
            granted=True,
            policy_version="v2.0-2026",
            ip_address=get_client_ip(request),
        )
    )

    record_audit_log(
        db,
        action="auth.register",
        resource_type="tenant",
        resource_id=tenant.id,
        details=f"Nuevo workspace SaaS '{tenant.name}' creado por {user.email} (verificación={delivery['mode']})",
        user=user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(user)

    access, refresh = create_token_pair(user)
    settings = get_settings()
    show_demo_code = (not delivery["delivered"]) and (
        settings.app_env != "production" or settings.deployment_mode == "saas_demo"
    )
    demo_code = ver_code if show_demo_code else ""
    return TokenPair(
        access_token=access,
        refresh_token=refresh,
        email_delivery_mode=str(delivery["mode"]),
        demo_verification_code=demo_code,
        user=UserOut.model_validate(user),
    )


@router.post("/verify-email", response_model=UserOut)
def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.email_verified:
        return UserOut.model_validate(current_user)

    now = datetime.now(timezone.utc)
    exp = current_user.verification_expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if not current_user.verification_code_hash or (exp and now > exp):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El código ha caducado. Solicita uno nuevo.",
        )
    if hash_code(payload.code) != current_user.verification_code_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Código de verificación incorrecto.",
        )

    current_user.email_verified = True
    current_user.verification_code_hash = ""
    current_user.verification_expires_at = None

    record_audit_log(
        db,
        action="auth.email_verified",
        resource_type="user",
        resource_id=current_user.id,
        details="Correo electrónico verificado correctamente",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/resend-verification")
def resend_verification(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.email_verified:
        return {"already_verified": True, "message": "Tu correo ya está verificado."}

    ver_code, delivery = _issue_verification_code(current_user)
    record_audit_log(
        db,
        action="auth.verification_resent",
        resource_type="user",
        resource_id=current_user.id,
        details=f"Código de verificación reenviado ({delivery['mode']})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()

    settings = get_settings()
    show_demo_code = (not delivery["delivered"]) and (
        settings.app_env != "production" or settings.deployment_mode == "saas_demo"
    )
    demo_code = ver_code if show_demo_code else ""
    return {
        "sent": True,
        "email_delivery_mode": delivery["mode"],
        "message": (
            "Código enviado a tu correo por SMTP."
            if delivery["delivered"]
            else "Modo demo sin SMTP configurado: usa el código de verificación mostrado."
        ),
        "demo_verification_code": demo_code,
    }


@router.post("/login", response_model=TokenPair)
def login(payload: UserLogin, request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    ip = get_client_ip(request)
    email = payload.email.lower().strip()
    rate_key = f"{ip}:{email}"

    login_rate_limiter.check(
        rate_key,
        max_attempts=settings.login_rate_limit_max_attempts,
        window_seconds=settings.login_rate_limit_window_seconds,
    )

    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit_log(
            db,
            action="auth.login_failed",
            resource_type="user",
            details=f"Intento fallido para {email}",
            ip_address=ip,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales incorrectas.",
        )

    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cuenta deshabilitada.")

    # Sync Platform SuperAdmin flag dynamically from PLATFORM_ADMIN_EMAILS env
    should_be_padmin = is_email_platform_admin(user.email)
    if user.is_platform_admin != should_be_padmin:
        user.is_platform_admin = should_be_padmin

    # If 2FA/MFA is active, issue short-lived challenge token instead of session JWTs
    if user.mfa_enabled:
        challenge = create_token(
            user.id,
            user.tenant_id,
            user.role,
            "mfa_challenge",
            timedelta(minutes=5),
        )
        record_audit_log(
            db,
            action="auth.mfa_challenge_issued",
            resource_type="user",
            resource_id=user.id,
            details="Esperando verificación 2FA (TOTP)",
            user=user,
            ip_address=ip,
        )
        db.commit()
        return TokenPair(mfa_required=True, mfa_challenge_token=challenge)

    login_rate_limiter.reset(rate_key)
    record_audit_log(
        db,
        action="auth.login_success",
        resource_type="user",
        resource_id=user.id,
        details="Inicio de sesión correcto",
        user=user,
        ip_address=ip,
    )
    db.commit()

    access, refresh = create_token_pair(user)
    return TokenPair(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.post("/login/mfa", response_model=TokenPair)
def verify_login_mfa(payload: MFALoginVerifyRequest, request: Request, db: Session = Depends(get_db)):
    """Complete login by validating the 6-digit TOTP code (or recovery code)."""
    ip = get_client_ip(request)
    decoded = decode_token(payload.mfa_challenge_token, expected_type="mfa_challenge")
    user = db.get(User, decoded["sub"])
    if not user or not user.is_active or not user.mfa_enabled:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Reto 2FA inválido.")

    if not _verify_mfa_or_recovery(user, payload.code):
        record_audit_log(
            db,
            action="auth.mfa_failed",
            resource_type="user",
            resource_id=user.id,
            details="Código 2FA incorrecto",
            user=user,
            ip_address=ip,
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Código 2FA inválido o caducado.")

    login_rate_limiter.reset(f"{ip}:{user.email}")
    record_audit_log(
        db,
        action="auth.login_mfa_success",
        resource_type="user",
        resource_id=user.id,
        details="Inicio de sesión verificado con 2FA (TOTP)",
        user=user,
        ip_address=ip,
    )
    db.commit()
    access, refresh = create_token_pair(user)
    return TokenPair(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.post("/mfa/setup", response_model=MFASetupOut)
def setup_mfa(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate a new RFC 6238 TOTP secret (Fernet encrypted) and inline SVG QR code."""
    secret = generate_totp_secret()
    current_user.mfa_secret_encrypted = encrypt_secret(secret)
    db.commit()

    uri = build_otpauth_uri(current_user.email, secret, issuer="Urraka")
    qr_uri = build_qr_svg_data_uri(uri)
    return MFASetupOut(secret=secret, otpauth_uri=uri, qr_svg_data_uri=qr_uri)


@router.post("/mfa/enable", response_model=MFAEnableOut)
def enable_mfa(
    payload: MFACodeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    secret = decrypt_secret(current_user.mfa_secret_encrypted)
    if not secret:
        raise HTTPException(status_code=400, detail="Primero debes iniciar la configuración 2FA (/mfa/setup).")
    if not verify_totp_code(secret, payload.code):
        raise HTTPException(status_code=400, detail="El código de 6 dígitos no coincide. Revisa la hora de tu móvil.")

    plain_codes, hashed_codes = generate_recovery_codes(6)
    current_user.mfa_enabled = True
    current_user.mfa_recovery_codes_json = json.dumps(hashed_codes)

    record_audit_log(
        db,
        action="auth.mfa_enabled",
        resource_type="user",
        resource_id=current_user.id,
        details="Autenticación de doble factor (2FA TOTP) activada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return MFAEnableOut(mfa_enabled=True, recovery_codes=plain_codes)


@router.post("/mfa/disable", status_code=status.HTTP_200_OK)
def disable_mfa(
    payload: MFADisableRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Contraseña incorrecta.")
    if current_user.mfa_enabled and not _verify_mfa_or_recovery(current_user, payload.code):
        raise HTTPException(status_code=400, detail="Código 2FA o de recuperación incorrecto.")

    current_user.mfa_enabled = False
    current_user.mfa_secret_encrypted = ""
    current_user.mfa_recovery_codes_json = "[]"

    record_audit_log(
        db,
        action="auth.mfa_disabled",
        resource_type="user",
        resource_id=current_user.id,
        details="Autenticación 2FA desactivada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return {"mfa_enabled": False}


@router.post("/refresh", response_model=TokenPair)
def refresh_tokens(payload: RefreshRequest, db: Session = Depends(get_db)):
    decoded = decode_token(payload.refresh_token, expected_type="refresh")
    user = db.get(User, decoded["sub"])
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión no válida.")

    access, refresh = create_token_pair(user)
    return TokenPair(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
def change_password(
    payload: PasswordChangeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La contraseña actual no es correcta.",
        )
    validate_password_strength(payload.new_password)
    current_user.password_hash = hash_password(payload.new_password)
    record_audit_log(
        db,
        action="auth.password_changed",
        resource_type="user",
        resource_id=current_user.id,
        details="Contraseña actualizada",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
