"""RFC 6238 TOTP (2FA / MFA) engine + QR SVG/PNG data-URL generator & recovery codes."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import secrets
import struct
import time
from urllib.parse import quote

import qrcode
import qrcode.image.svg


def generate_totp_secret() -> str:
    """Generate a 160-bit RFC 4648 Base32 secret (compatible with Google Authenticator/Authy)."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _totp_at(secret_b32: str, counter: int, digits: int = 6) -> str:
    pad = "=" * (-len(secret_b32) % 8)
    key = base64.b32decode(secret_b32.upper() + pad, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10**digits)).zfill(digits)


def current_totp_code(secret_b32: str, interval: int = 30) -> str:
    return _totp_at(secret_b32, int(time.time() // interval))


def verify_totp_code(secret_b32: str, code: str, *, interval: int = 30, window: int = 2) -> bool:
    cleaned = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(cleaned) != 6:
        return False
    now_counter = int(time.time() // interval)
    for delta in range(-window, window + 1):
        expected = _totp_at(secret_b32, now_counter + delta)
        if hmac.compare_digest(expected, cleaned):
            return True
    return False


def build_otpauth_uri(email: str, secret_b32: str, issuer: str = "Urraka") -> str:
    label = quote(f"{issuer}:{email}")
    return f"otpauth://totp/{label}?secret={secret_b32}&issuer={quote(issuer)}&algorithm=SHA1&digits=6&period=30"


def build_qr_svg_data_uri(otpauth_uri: str) -> str:
    """Render an inline SVG data URI QR code (no external CDN or image leak!)."""
    img = qrcode.make(otpauth_uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2)
    buf = io.BytesIO()
    img.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{b64}"


def generate_recovery_codes(count: int = 6) -> tuple[list[str], list[str]]:
    """Return (plaintext_codes_shown_once, sha256_hashes_for_db)."""
    plain: list[str] = []
    hashes: list[str] = []
    for _ in range(count):
        raw = f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
        plain.append(raw)
        hashes.append(hash_code(raw))
    return plain, hashes


def hash_code(code: str) -> str:
    return hashlib.sha256(code.strip().upper().encode("utf-8")).hexdigest()


def generate_email_verification_code() -> str:
    return f"{secrets.randbelow(1000000):06d}"
