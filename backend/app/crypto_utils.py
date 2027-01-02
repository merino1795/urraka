"""Authenticated secret encryption (Fernet) & SSRF URL validation for BYOAI endpoints."""

from __future__ import annotations

import base64
import hashlib
import ipaddress
import socket
from urllib.parse import urlparse

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import HTTPException, status

from app.config import get_settings

BLOCKED_METADATA_HOSTS = {
    "169.254.169.254",
    "metadata.google.internal",
    "metadata.goog",
    "100.100.100.200",
    "169.254.170.2",
    "fd00:ec2::254",
}


def _fernet() -> Fernet:
    """Derive Fernet key via HKDF-SHA256 from FERNET_SECRET_KEY (or domain-separated SECRET_KEY)."""
    settings = get_settings()
    raw_ikm = (settings.fernet_secret_key or settings.secret_key).encode("utf-8")
    hkdf = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"urraka-fernet-hkdf-salt-v2",
        info=b"urraka-at-rest-encryption-v2",
    )
    key_bytes = hkdf.derive(raw_ikm)
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def _fernet_v1() -> Fernet:
    """Backwards-compatible key derivation (v1 salted SHA-256)."""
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
    for cipher_factory in (_fernet, _fernet_v1, _legacy_fernet):
        try:
            return cipher_factory().decrypt(raw).decode("utf-8")
        except Exception:
            continue
    return ""


def mask_api_key(key: str) -> str:
    cleaned = key.strip()
    if len(cleaned) <= 8:
        return "****" if cleaned else ""
    return f"{cleaned[:4]}...{cleaned[-4:]}"


def _check_ip_blocking(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address, mode: str) -> None:
    if str(ip_obj) in BLOCKED_METADATA_HOSTS or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dirección IP bloqueada por seguridad (protección anti-SSRF contra metadatos/link-local).",
        )
    if mode == "online" and (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los proveedores de IA online no pueden apuntar a IPs privadas, locales o reservadas (anti-SSRF).",
        )


def validate_ai_endpoint_url(url: str, mode: str) -> str:
    """Validate user-supplied AI URL while blocking SSRF to cloud metadata and internal hosts."""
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

    host = parsed.hostname.lower().strip("[]")
    if host in BLOCKED_METADATA_HOSTS or host.endswith(".internal"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Destino bloqueado por seguridad (protección anti-SSRF contra metadatos cloud).",
        )

    if mode == "online" and parsed.scheme != "https":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los proveedores de IA online deben usar HTTPS cifrado.",
        )

    if mode == "online" and host in {"localhost", "localhost.localdomain"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los proveedores de IA online no pueden apuntar a localhost (anti-SSRF).",
        )

    try:
        ip = ipaddress.ip_address(host)
        _check_ip_blocking(ip, mode)
    except ValueError:
        # Hostname (domain): resolve DNS best-effort to block DNS rebinding / metadata aliases
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
            for info in infos:
                sockaddr = info[4]
                resolved_ip = ipaddress.ip_address(sockaddr[0])
                _check_ip_blocking(resolved_ip, mode)
        except HTTPException:
            raise
        except OSError:
            # DNS resolution may fail in offline/test environments; literal checks above already ran
            pass

    return cleaned
