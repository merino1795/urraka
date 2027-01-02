"""Authenticated secret encryption (Fernet) & SSRF URL validation for BYOAI endpoints."""

from __future__ import annotations

import base64
import hashlib
import ipaddress
from urllib.parse import urlparse

from cryptography.fernet import Fernet
from fastapi import HTTPException, status

from app.config import get_settings

BLOCKED_METADATA_HOSTS = {
    "169.254.169.254",
    "metadata.google.internal",
    "metadata.goog",
    "100.100.100.200",
    "169.254.170.2",
}


def _fernet() -> Fernet:
    # Separate Fernet key derivation from JWT key to avoid reutilization (H4/C4)
    # Uses a distinct prefix to ensure different entropy from the JWT secret_key
    settings = get_settings()
    fernet_salt = b"urraka-fernet-separate-key-v1"
    key_bytes = hashlib.sha256(fernet_salt + settings.secret_key.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def _legacy_fernet() -> Fernet:
    """Backwards-compatible key derivation for secrets encrypted before the Fernet salt migration."""
    key_bytes = hashlib.sha256(get_settings().secret_key.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def encrypt_secret(plaintext: str) -> str:
    if not plaintext:
        return ""
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("ascii")


def decrypt_secret(ciphertext: str) -> str:
    if not ciphertext:
        return ""
    raw = ciphertext.encode("ascii")
    try:
        return _fernet().decrypt(raw).decode("utf-8")
    except Exception:
        try:
            return _legacy_fernet().decrypt(raw).decode("utf-8")
        except Exception:
            return ""


def mask_api_key(key: str) -> str:
    cleaned = key.strip()
    if len(cleaned) <= 8:
        return "****" if cleaned else ""
    return f"{cleaned[:4]}...{cleaned[-4:]}"


def validate_ai_endpoint_url(url: str, mode: str) -> str:
    """Validate user-supplied AI URL while blocking SSRF to cloud metadata services."""
    cleaned = url.strip().rstrip("/")
    if not cleaned:
        return ""

    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La URL del servidor de IA debe empezar por http:// o https://.",
        )
    if not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="La URL del servidor de IA debe contener un host o IP válida.",
        )
    if parsed.username or parsed.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No incluyas credenciales embebidas en la URL; usa el campo API Key.",
        )

    host = parsed.hostname.lower()
    if host in BLOCKED_METADATA_HOSTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Destino bloqueado por seguridad (protección anti-SSRF contra metadatos cloud).",
        )

    try:
        ip = ipaddress.ip_address(host)
        if ip.is_link_local or ip.is_multicast or ip.is_unspecified:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Dirección IP no permitida (link-local / multicast / no especificada).",
            )
    except ValueError:
        # Hostname (domain), not raw IP
        pass

    if mode == "online" and parsed.scheme != "https":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los proveedores de IA online deben usar HTTPS cifrado.",
        )

    return cleaned
