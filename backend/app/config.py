"""Application configuration with strict security guardrails."""

from __future__ import annotations

import logging
from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger("urraka.config")

DEFAULT_DEV_SECRET = "dev-only-change-me-in-production-use-64-random-chars"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "production", "test"] = "development"
    app_name: str = "Urraka"
    app_version: str = "2.0.0"

    # Deployment model:
    #   saas_demo   -> Public demo/trial & vendor license server (Render + Neon)
    #   self_hosted -> Dedicated on-premise client server controlled by Ed25519 subscription license
    deployment_mode: Literal["saas_demo", "self_hosted"] = "saas_demo"

    # Platform SuperAdmin operator emails (strictly separated from client tenants; zero access to client audit data)
    platform_admin_emails: str = "admin@urraka.app"

    # Payment Gateway (Stripe Checkout + Webhooks; falls back to transparent Sandbox simulation when unset)
    stripe_secret_key: str = ""
    stripe_webhook_secret: str = ""
    stripe_price_pro: str = ""
    stripe_price_enterprise: str = ""
    public_app_url: str = "https://urraka-saas.onrender.com"

    # Ed25519 asymmetric licensing (private key ONLY on vendor server; public key on client servers)
    license_signing_private_key: str = ""
    license_public_key: str = ""
    license_key: str = ""
    license_server_url: str = ""

    secret_key: str = Field(default=DEFAULT_DEV_SECRET, min_length=32)
    # Optional independent key for Fernet encryption (API keys, 2FA secrets, S3 creds).
    # When unset, derived via HKDF-SHA256 with domain separation from secret_key.
    fernet_secret_key: str = ""
    jwt_algorithm: Literal["HS256"] = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7

    database_url: str = "sqlite:///./urraka.db"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000"
    # Trusted reverse-proxy IPs/CIDRs allowed to supply X-Forwarded-For (Render, Docker, localhost)
    trusted_proxies: str = "127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16"

    storage_backend: Literal["database", "local", "s3"] = "database"
    local_storage_dir: str = "./local_uploads"
    max_upload_mb: int = 10
    max_large_analysis_mb: int = 500

    s3_endpoint_url: str = ""
    s3_bucket_name: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_region: str = "auto"

    ai_provider: Literal["local", "gemini", "openai"] = "local"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    # Caducidad y rate limit
    login_rate_limit_max_attempts: int = 10
    login_rate_limit_window_seconds: int = 300
    password_reset_token_minutes: int = 30
    password_reset_cooldown_hours: int = 24

    # Correo transaccional SMTP (verificación de cuenta, soporte, alertas)
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "no-reply@urraka.app"
    smtp_use_tls: bool = True
    support_email: str = "soporte@urraka.app"

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        # Never allow wildcard when credentials are enabled
        return [o for o in origins if o != "*"]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def max_large_analysis_bytes(self) -> int:
        return self.max_large_analysis_mb * 1024 * 1024

    @property
    def normalized_database_url(self) -> str:
        url = self.database_url.strip()
        if url.startswith("postgres://"):
            return url.replace("postgres://", "postgresql+psycopg://", 1)
        if url.startswith("postgresql://") and "+psycopg" not in url:
            return url.replace("postgresql://", "postgresql+psycopg://", 1)
        return url

    @model_validator(mode="after")
    def validate_production_security(self) -> "Settings":
        # Block DEFAULT_DEV_SECRET in production AND self_hosted modes (C2)
        strict_mode = self.app_env == "production" or (
            self.deployment_mode == "self_hosted" and self.app_env != "test"
        )
        if strict_mode:
            if self.secret_key == DEFAULT_DEV_SECRET or len(self.secret_key) < 32:
                raise ValueError(
                    "SECRET_KEY debe configurarse con al menos 32 caracteres aleatorios en producción o self-hosted."
                )
            raw_origins = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
            if "*" in raw_origins:
                raise ValueError(
                    "CORS_ORIGINS no puede contener '*' en producción; especifica los orígenes permitidos explícitamente."
                )
            if self.storage_backend == "s3":
                required = (
                    self.s3_endpoint_url,
                    self.s3_bucket_name,
                    self.s3_access_key_id,
                    self.s3_secret_access_key,
                )
                if not all(required):
                    raise ValueError(
                        "Faltan variables S3_* obligatorias cuando STORAGE_BACKEND=s3."
                    )
            if not self.smtp_host or not self.smtp_password:
                logger.warning(
                    "SMTP_HOST o SMTP_PASSWORD no están configurados en producción: "
                    "los correos de seguridad (verificación, recuperación y alertas 2FA) funcionarán en modo simulado."
                )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
