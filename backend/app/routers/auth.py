"""Authentication, Email Verification, RFC 6238 2FA/MFA (TOTP + QR + Recovery Codes) & Profile."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

from fastapi import APIRouter, Body, Depends, File, HTTPException, Request, Response, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError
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
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    MFACodeRequest,
    MFADisableRequest,
    MFAEnableOut,
    MFALoginVerifyRequest,
    MFASetupOut,
    PasswordChangeRequest,
    RefreshRequest,
    ResetPasswordConfirmRequest,
    ResetTokenInspectResponse,
    TokenPair,
    UserLogin,
    UserOut,
    UserProfileUpdate,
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
    password_version_hash,
    record_audit_log,
    revoke_token_jti,
    slugify_tenant,
    validate_password_strength,
    verify_password,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Autenticación, Verificación de Correo y 2FA"])

REFRESH_COOKIE_NAME = "urraka_refresh_token"


def _set_refresh_cookie(response: Response, refresh_token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=(settings.app_env == "production"),
        samesite="strict",
        path="/api/v1/auth",
        max_age=settings.refresh_token_expire_days * 86400,
    )


def _clear_refresh_cookie(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path="/api/v1/auth",
        httponly=True,
        secure=(settings.app_env == "production"),
        samesite="strict",
    )


def _hash_email_verification_code(email: str, code: str) -> str:
    """Cryptographically bind verification code to the specific account email (L2)."""
    return hash_code(f"{email.lower().strip()}:{code.strip()}")


def _issue_verification_code(user: User) -> tuple[str, dict]:
    code = generate_email_verification_code()
    user.email_verified = False
    user.verification_code_hash = _hash_email_verification_code(user.email, code)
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
        html_title="Verifica tu correo electrónico",
        html_greeting=f"Hola {user.full_name},",
        html_paragraphs=[
            "Gracias por registrarte en Urraka. Para activar tu cuenta y proteger el acceso a tu workspace de auditoría, introduce el siguiente código de verificación en la plataforma:",
        ],
        highlight_code=code,
        highlight_label="Código de verificación (válido 15 minutos)",
        notice_title="¿No has creado esta cuenta?",
        notice_text="Si no has solicitado este registro, puedes ignorar este mensaje con total seguridad. Ninguna acción se realizará sin el código.",
        category_badge="VERIFICACIÓN DE CUENTA · URRAKA",
    )
    return code, delivery


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def _mask_email(email: str) -> str:
    if "@" not in email:
        return "***"
    local, domain = email.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


def _resolve_frontend_base_url(request: Request) -> str:
    settings = get_settings()
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin and origin in {o.rstrip("/") for o in settings.cors_origins_list}:
        return origin
    return settings.public_app_url.rstrip("/")


def _verify_mfa_or_recovery(user: User, code: str) -> tuple[bool, str, int]:
    """Verify TOTP first; fall back to single-use recovery code and burn it immediately (H1)."""
    secret = decrypt_secret(user.mfa_secret_encrypted)
    stored_hashes: list[str] = json.loads(user.mfa_recovery_codes_json or "[]")
    if secret and verify_totp_code(secret, code):
        return True, "totp", len(stored_hashes)

    # Fallback: single-use recovery code
    candidate_hash = hash_code(code)
    if candidate_hash in stored_hashes:
        stored_hashes.remove(candidate_hash)
        user.mfa_recovery_codes_json = json.dumps(stored_hashes)
        return True, "recovery_code", len(stored_hashes)
    return False, "none", len(stored_hashes)


def _notify_recovery_code_used(user: User, action_label: str, remaining_codes: int, ip: str) -> None:
    send_transactional_email(
        to_email=user.email,
        subject="Alerta de seguridad: se usó un código de recuperación 2FA en Urraka",
        body_text=(
            f"Hola {user.full_name},\n\n"
            f"Se ha utilizado un código de recuperación 2FA de un solo uso para {action_label} desde la IP {ip}.\n"
            f"Códigos de recuperación restantes: {remaining_codes}.\n\n"
            f"Si no reconoces esta acción, cambia tu contraseña y contacta con {get_settings().support_email}."
        ),
        html_title="Uso de código de recuperación 2FA",
        html_greeting=f"Hola {user.full_name},",
        html_paragraphs=[
            f"Se ha consumido uno de tus códigos de recuperación 2FA para {action_label} (IP: {ip}).",
            f"Te quedan {remaining_codes} código(s) de recuperación disponible(s). Este código ya no puede volver a usarse.",
        ],
        notice_title="¿No realizaste esta operación?",
        notice_text=f"Cambia tu contraseña de inmediato y contacta con soporte ({get_settings().support_email}).",
        category_badge="ALERTA 2FA · URRAKA",
    )


@router.post("/register", response_model=TokenPair, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, request: Request, response: Response, db: Session = Depends(get_db)):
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
    _set_refresh_cookie(response, refresh)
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

    ip = get_client_ip(request)
    verify_rate_key = f"verify_email:{ip}:{current_user.id}"
    login_rate_limiter.check(verify_rate_key, max_attempts=5, window_seconds=900)

    now = datetime.now(timezone.utc)
    exp = current_user.verification_expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)

    if not current_user.verification_code_hash or (exp and now > exp):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El código ha caducado. Solicita uno nuevo.",
        )
    bound_hash = _hash_email_verification_code(current_user.email, payload.code)
    if bound_hash != current_user.verification_code_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Código de verificación incorrecto.",
        )
    login_rate_limiter.reset(verify_rate_key)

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
def login(payload: UserLogin, request: Request, response: Response, db: Session = Depends(get_db)):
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
    _set_refresh_cookie(response, refresh)
    return TokenPair(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.post("/login/mfa", response_model=TokenPair)
def verify_login_mfa(
    payload: MFALoginVerifyRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Complete login by validating the 6-digit TOTP code (or single-use recovery code)."""
    settings = get_settings()
    ip = get_client_ip(request)
    decoded = decode_token(payload.mfa_challenge_token, expected_type="mfa_challenge")
    user = db.get(User, decoded["sub"])
    if not user or not user.is_active or not user.mfa_enabled:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Reto 2FA inválido.")

    mfa_rate_key = f"mfa:{ip}:{user.id}"
    login_rate_limiter.check(
        mfa_rate_key,
        max_attempts=settings.login_rate_limit_max_attempts,
        window_seconds=settings.login_rate_limit_window_seconds,
    )

    mfa_ok, mfa_method, remaining_codes = _verify_mfa_or_recovery(user, payload.code)
    if not mfa_ok:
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
    login_rate_limiter.reset(mfa_rate_key)
    if mfa_method == "recovery_code":
        record_audit_log(
            db,
            action="auth.mfa_recovery_code_used",
            resource_type="user",
            resource_id=user.id,
            details=f"Código de recuperación 2FA consumido en login (restantes={remaining_codes})",
            user=user,
            ip_address=ip,
        )
        _notify_recovery_code_used(user, "iniciar sesión", remaining_codes, ip)
    record_audit_log(
        db,
        action="auth.login_mfa_success",
        resource_type="user",
        resource_id=user.id,
        details=f"Inicio de sesión verificado con 2FA (método={mfa_method})",
        user=user,
        ip_address=ip,
    )
    db.commit()
    access, refresh = create_token_pair(user)
    _set_refresh_cookie(response, refresh)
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
    ip = get_client_ip(request)
    if not verify_password(payload.password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Contraseña incorrecta.")
    mfa_method = "none"
    remaining_codes = 0
    if current_user.mfa_enabled:
        mfa_ok, mfa_method, remaining_codes = _verify_mfa_or_recovery(current_user, payload.code)
        if not mfa_ok:
            raise HTTPException(status_code=400, detail="Código 2FA o de recuperación incorrecto.")

    current_user.mfa_enabled = False
    current_user.mfa_secret_encrypted = ""
    current_user.mfa_recovery_codes_json = "[]"

    if mfa_method == "recovery_code":
        record_audit_log(
            db,
            action="auth.mfa_recovery_code_used",
            resource_type="user",
            resource_id=current_user.id,
            details=f"Código de recuperación 2FA consumido para desactivar 2FA (restantes previos={remaining_codes})",
            user=current_user,
            ip_address=ip,
        )
        _notify_recovery_code_used(current_user, "desactivar 2FA", 0, ip)

    record_audit_log(
        db,
        action="auth.mfa_disabled",
        resource_type="user",
        resource_id=current_user.id,
        details=f"Autenticación 2FA desactivada (método={mfa_method})",
        user=current_user,
        ip_address=ip,
    )
    db.commit()
    return {"mfa_enabled": False}


@router.post("/refresh", response_model=TokenPair)
def refresh_tokens(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    raw_refresh = (payload.refresh_token if payload and payload.refresh_token else "") or (
        request.cookies.get(REFRESH_COOKIE_NAME) or ""
    )
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token ausente.")

    decoded = decode_token(raw_refresh, expected_type="refresh")
    user = db.get(User, decoded["sub"])
    if not user or not user.is_active:
        _clear_refresh_cookie(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sesión no válida.")

    token_pvh = decoded.get("pvh")
    if token_pvh and token_pvh != password_version_hash(user.password_hash):
        _clear_refresh_cookie(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesión caducada tras un cambio de contraseña. Inicia sesión de nuevo.",
        )

    # Refresh token rotation: revoke the used refresh token JTI immediately (H5)
    if decoded.get("jti") and decoded.get("exp"):
        revoke_token_jti(str(decoded["jti"]), float(decoded["exp"]))

    access, refresh = create_token_pair(user)
    _set_refresh_cookie(response, refresh)
    return TokenPair(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    """Revoke active access/refresh JWT JTIs and clear the HttpOnly refresh cookie (C3/H5)."""
    ip = get_client_ip(request)
    user_obj: User | None = None

    auth_header = request.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        raw_access = auth_header[7:].strip()
        try:
            dec = decode_token(raw_access, expected_type="access")
            revoke_token_jti(str(dec.get("jti") or ""), float(dec.get("exp") or 0))
            user_obj = db.get(User, dec["sub"])
        except HTTPException:
            pass

    raw_refresh = (payload.refresh_token if payload and payload.refresh_token else "") or (
        request.cookies.get(REFRESH_COOKIE_NAME) or ""
    )
    if raw_refresh:
        try:
            dec_ref = decode_token(raw_refresh, expected_type="refresh")
            revoke_token_jti(str(dec_ref.get("jti") or ""), float(dec_ref.get("exp") or 0))
            if not user_obj:
                user_obj = db.get(User, dec_ref["sub"])
        except HTTPException:
            pass

    _clear_refresh_cookie(response)
    if user_obj:
        record_audit_log(
            db,
            action="auth.logout",
            resource_type="user",
            resource_id=user_obj.id,
            details="Sesión cerrada y tokens revocados",
            user=user_obj,
            ip_address=ip,
        )
        db.commit()
    return {"logged_out": True}


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut)
def update_my_profile(
    payload: UserProfileUpdate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    new_name = payload.full_name.strip()
    if len(new_name) < 2:
        raise HTTPException(status_code=400, detail="El nombre debe tener al menos 2 caracteres.")
    current_user.full_name = new_name
    record_audit_log(
        db,
        action="auth.profile_updated",
        resource_type="user",
        resource_id=current_user.id,
        details="Perfil de usuario actualizado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


MAX_AVATAR_UPLOAD_BYTES = 4 * 1024 * 1024  # 4 MB raw upload limit before 128x128 re-encoding
ALLOWED_AVATAR_FORMATS = {"PNG", "JPEG", "WEBP"}


@router.post("/me/avatar", response_model=UserOut)
async def upload_my_avatar(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    raw = await file.read(MAX_AVATAR_UPLOAD_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Archivo de imagen vacío.")
    if len(raw) > MAX_AVATAR_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="La imagen supera el límite de 4 MB.")

    try:
        with Image.open(io.BytesIO(raw)) as img:
            fmt = (img.format or "").upper()
            if fmt not in ALLOWED_AVATAR_FORMATS:
                raise HTTPException(
                    status_code=415,
                    detail="Formato no admitido. Sube una imagen PNG, JPG o WEBP.",
                )
            transposed = ImageOps.exif_transpose(img)
            rgb = transposed.convert("RGB")
            cropped = ImageOps.fit(rgb, (128, 128), method=Image.Resampling.LANCZOS)

            out = io.BytesIO()
            try:
                cropped.save(out, format="WEBP", quality=82, method=4)
                mime = "image/webp"
            except Exception:
                out = io.BytesIO()
                cropped.save(out, format="JPEG", quality=84, optimize=True)
                mime = "image/jpeg"
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="El archivo no es una imagen válida.")

    encoded = base64.b64encode(out.getvalue()).decode("ascii")
    current_user.avatar_data = f"data:{mime};base64,{encoded}"
    record_audit_log(
        db,
        action="auth.avatar_updated",
        resource_type="user",
        resource_id=current_user.id,
        details=f"Avatar actualizado ({len(out.getvalue())} bytes, {mime})",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.delete("/me/avatar", response_model=UserOut)
def delete_my_avatar(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.avatar_data = ""
    record_audit_log(
        db,
        action="auth.avatar_deleted",
        resource_type="user",
        resource_id=current_user.id,
        details="Avatar de perfil eliminado",
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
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


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Send a single-use expiring password reset link with configurable cooldown (default: once per 24h)."""
    settings = get_settings()
    ip = get_client_ip(request)
    email = payload.email.lower().strip()
    rate_key = f"pwdreset:{ip}:{email}"
    login_rate_limiter.check(
        rate_key,
        max_attempts=settings.login_rate_limit_max_attempts,
        window_seconds=settings.login_rate_limit_window_seconds,
    )

    expires_minutes = max(5, settings.password_reset_token_minutes)
    cooldown_hours = max(1, settings.password_reset_cooldown_hours)
    generic_msg = (
        f"Si existe una cuenta asociada a {email}, hemos enviado un enlace de recuperación válido durante "
        f"{expires_minutes} minutos. Por seguridad solo se permite una recuperación cada {cooldown_hours} horas."
    )

    user = db.scalar(select(User).where(User.email == email))
    if not user or not user.is_active:
        return ForgotPasswordResponse(
            message=generic_msg,
            email_delivery_mode="processed",
            expires_minutes=expires_minutes,
            cooldown_hours=cooldown_hours,
        )

    now = datetime.now(timezone.utc)
    cooldown_delta = timedelta(hours=cooldown_hours)
    last_event = max(
        [d for d in (_as_utc(user.password_reset_completed_at), _as_utc(user.password_reset_requested_at)) if d is not None],
        default=None,
    )
    if last_event and (now - last_event) < cooldown_delta:
        remaining_sec = int((cooldown_delta - (now - last_event)).total_seconds())
        rem_hours = max(1, (remaining_sec + 3599) // 3600)
        record_audit_log(
            db,
            action="auth.password_reset_cooldown_blocked",
            resource_type="user",
            resource_id=user.id,
            details=f"Intento de recuperación bloqueado por límite de {cooldown_hours}h",
            user=user,
            ip_address=ip,
        )
        db.commit()
        is_demo_env = settings.app_env != "production" or settings.deployment_mode == "saas_demo"
        return ForgotPasswordResponse(
            message=(
                f"Ya se solicitó o completó una recuperación de contraseña recientemente. "
                f"Por seguridad solo se permite una recuperación cada {cooldown_hours} horas (inténtalo de nuevo en ~{rem_hours} h)."
                if is_demo_env
                else generic_msg
            ),
            email_delivery_mode="cooldown_blocked",
            expires_minutes=expires_minutes,
            cooldown_hours=cooldown_hours,
            cooldown_active=is_demo_env,
        )

    raw_token = secrets.token_urlsafe(32)
    user.password_reset_token_hash = _hash_reset_token(raw_token)
    user.password_reset_expires_at = now + timedelta(minutes=expires_minutes)
    user.password_reset_requested_at = now

    base_url = _resolve_frontend_base_url(request)
    reset_url = f"{base_url}/?reset_token={quote(raw_token, safe='')}"

    mfa_note = (
        " Como tienes la verificación en 2 pasos (2FA) activada, también te pediremos tu código autenticador (o un código de recuperación) para confirmar el cambio."
        if user.mfa_enabled
        else ""
    )

    delivery = send_transactional_email(
        to_email=user.email,
        subject="Recuperación de contraseña en Urraka",
        body_text=(
            f"Hola {user.full_name},\n\n"
            f"Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en Urraka.\n"
            f"Abre este enlace seguro (caduca en {expires_minutes} minutos y es de un solo uso):\n\n"
            f"{reset_url}\n\n"
            f"Por seguridad solo se permite una recuperación cada {cooldown_hours} horas.{mfa_note}\n"
            f"Si no has solicitado este cambio, ignora este mensaje.\n"
            f"— Equipo Urraka · Soporte: {settings.support_email}"
        ),
        html_title="Restablece tu contraseña de acceso",
        html_greeting=f"Hola {user.full_name},",
        html_paragraphs=[
            "Hemos recibido una solicitud para cambiar la contraseña de tu cuenta en Urraka sin necesidad de recordar la contraseña anterior.",
            f"Pulsa el siguiente botón para elegir una nueva contraseña segura. Este enlace es de un solo uso y caduca en {expires_minutes} minutos.",
        ],
        action_label="Restablecer mi contraseña",
        action_url=reset_url,
        notice_title="Política de seguridad y doble factor",
        notice_text=(
            f"Solo se permite solicitar una recuperación cada {cooldown_hours} horas.{mfa_note} "
            "Si no has solicitado este cambio, puedes ignorar este correo y tu contraseña actual seguirá intacta."
        ),
        category_badge="RECUPERACIÓN DE ACCESO · URRAKA",
    )

    record_audit_log(
        db,
        action="auth.password_reset_requested",
        resource_type="user",
        resource_id=user.id,
        details=f"Enlace de recuperación emitido (caduca {expires_minutes}m, entrega={delivery['mode']})",
        user=user,
        ip_address=ip,
    )
    db.commit()

    show_demo_link = (not delivery["delivered"]) and (
        settings.app_env != "production" or settings.deployment_mode == "saas_demo"
    )
    return ForgotPasswordResponse(
        message=(
            f"Hemos enviado un enlace de recuperación a {email} válido durante {expires_minutes} minutos."
            if delivery["delivered"]
            else generic_msg
        ),
        email_delivery_mode=str(delivery["mode"]),
        expires_minutes=expires_minutes,
        cooldown_hours=cooldown_hours,
        demo_reset_url=reset_url if show_demo_link else "",
    )


@router.get("/password-reset/inspect", response_model=ResetTokenInspectResponse)
def inspect_password_reset_token(token: str, db: Session = Depends(get_db)):
    """Check if a password reset link is still valid and whether 2FA verification is required."""
    if not token or len(token.strip()) < 16:
        return ResetTokenInspectResponse(valid=False, message="El enlace de recuperación no es válido.")

    token_hash = _hash_reset_token(token)
    user = db.scalar(select(User).where(User.password_reset_token_hash == token_hash))
    if not user or not user.is_active:
        return ResetTokenInspectResponse(valid=False, message="El enlace no es válido o ya fue utilizado.")

    now = datetime.now(timezone.utc)
    exp = _as_utc(user.password_reset_expires_at)
    if not exp or now > exp:
        return ResetTokenInspectResponse(
            valid=False,
            message="El enlace de recuperación ha caducado. Solicita uno nuevo cuando corresponda.",
        )

    remaining_min = max(1, int((exp - now).total_seconds() // 60) + 1)
    return ResetTokenInspectResponse(
        valid=True,
        mfa_required=bool(user.mfa_enabled),
        email_masked=_mask_email(user.email),
        expires_in_minutes=remaining_min,
        message="Enlace verificado.",
    )


@router.post("/reset-password", status_code=status.HTTP_200_OK)
def confirm_password_reset(
    payload: ResetPasswordConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Complete password recovery without old password; enforces 2FA code if enabled on the account."""
    settings = get_settings()
    ip = get_client_ip(request)
    token_hash = _hash_reset_token(payload.token)
    rate_key = f"pwdconfirm:{ip}:{token_hash[:16]}"
    login_rate_limiter.check(
        rate_key,
        max_attempts=settings.login_rate_limit_max_attempts,
        window_seconds=settings.login_rate_limit_window_seconds,
    )

    user = db.scalar(select(User).where(User.password_reset_token_hash == token_hash))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El enlace de recuperación no es válido o ya fue utilizado.",
        )

    now = datetime.now(timezone.utc)
    exp = _as_utc(user.password_reset_expires_at)
    if not exp or now > exp:
        user.password_reset_token_hash = ""
        user.password_reset_expires_at = None
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El enlace de recuperación ha caducado.",
        )

    if user.mfa_enabled:
        if not payload.mfa_code.strip():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Esta cuenta tiene verificación en 2 pasos (2FA) activa. Introduce tu código autenticador o de recuperación.",
            )
        mfa_ok, mfa_method, remaining_codes = _verify_mfa_or_recovery(user, payload.mfa_code.strip())
        if not mfa_ok:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Código 2FA o de recuperación incorrecto.",
            )
        if mfa_method == "recovery_code":
            record_audit_log(
                db,
                action="auth.mfa_recovery_code_used",
                resource_type="user",
                resource_id=user.id,
                details=f"Código de recuperación 2FA consumido en recuperación de contraseña (restantes={remaining_codes})",
                user=user,
                ip_address=ip,
            )
            _notify_recovery_code_used(user, "restablecer la contraseña", remaining_codes, ip)

    validate_password_strength(payload.new_password)
    user.password_hash = hash_password(payload.new_password)
    user.password_reset_token_hash = ""
    user.password_reset_expires_at = None
    user.password_reset_completed_at = now
    login_rate_limiter.reset(rate_key)

    send_transactional_email(
        to_email=user.email,
        subject="Tu contraseña de Urraka ha sido actualizada",
        body_text=(
            f"Hola {user.full_name},\n\n"
            "Te confirmamos que la contraseña de tu cuenta en Urraka se ha restablecido correctamente.\n"
            f"Si no reconoces esta acción, contacta de inmediato con {get_settings().support_email}."
        ),
        html_title="Contraseña actualizada correctamente",
        html_greeting=f"Hola {user.full_name},",
        html_paragraphs=[
            "Te confirmamos que la contraseña de acceso a tu workspace de Urraka ha sido cambiada mediante el enlace de recuperación.",
            "El enlace utilizado ha quedado invalidado automáticamente.",
        ],
        notice_title="¿No realizaste este cambio?",
        notice_text=(
            f"Contacta de inmediato con soporte ({get_settings().support_email}) y revisa la actividad de tu cuenta en el Audit Trail."
        ),
        category_badge="ALERTA DE SEGURIDAD · URRAKA",
    )

    record_audit_log(
        db,
        action="auth.password_reset_completed",
        resource_type="user",
        resource_id=user.id,
        details=f"Contraseña restablecida vía enlace seguro (2FA={'sí' if user.mfa_enabled else 'no'})",
        user=user,
        ip_address=ip,
    )
    db.commit()
    return {"message": "Contraseña actualizada correctamente. Ya puedes iniciar sesión con tu nueva contraseña."}
