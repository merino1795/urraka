"""Urraka FastAPI application entrypoint with hardened security headers."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.routers import (
    ai_config,
    analyzer,
    audit_logs,
    audits,
    auth,
    email_shield,
    evidences,
    frameworks,
    licensing,
    privacy,
    reports,
    storage_config,
    support,
    tech_audit,
    tenant,
)
from app.seed_frameworks import seed_frameworks


from sqlalchemy import text


def _ensure_v2_columns() -> None:
    """Safely add multi-framework columns to existing local SQLite/Postgres tables if upgrading."""
    alters = [
        "ALTER TABLE audit_projects ADD COLUMN framework_codes_csv VARCHAR(120) DEFAULT '' NOT NULL",
        "ALTER TABLE audit_controls ADD COLUMN framework_code VARCHAR(40) DEFAULT '' NOT NULL",
        "ALTER TABLE users ADD COLUMN email_verified BOOLEAN DEFAULT 0 NOT NULL",
        "ALTER TABLE users ADD COLUMN verification_code_hash VARCHAR(64) DEFAULT '' NOT NULL",
        "ALTER TABLE users ADD COLUMN verification_expires_at DATETIME",
        "ALTER TABLE users ADD COLUMN mfa_enabled BOOLEAN DEFAULT 0 NOT NULL",
        "ALTER TABLE users ADD COLUMN mfa_secret_encrypted TEXT DEFAULT '' NOT NULL",
        "ALTER TABLE users ADD COLUMN mfa_recovery_codes_json TEXT DEFAULT '[]' NOT NULL",
    ]
    with engine.begin() as conn:
        for stmt in alters:
            try:
                conn.execute(text(stmt))
            except Exception:
                pass


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_v2_columns()
    with SessionLocal() as db:
        seed_frameworks(db)
    yield


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title=f"{settings.app_name} API",
        version=settings.app_version,
        description=(
            "API segura de Urraka para gestión de cumplimiento normativo en ciberseguridad "
            "(ENS, ISO/IEC 27001:2022, RGPD/LOPDGDD, NIS2), gestión de evidencias con cadena de "
            "custodia SHA-256 y generación automatizada de informes PDF/DOCX/Markdown."
        ),
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.middleware("http")
    async def security_headers_middleware(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy",
            "geolocation=(), microphone=(), camera=(self), payment=()",
        )
        # Allow Swagger UI CDN scripts on /docs and /redoc; strict CSP elsewhere
        if not request.url.path.startswith(("/docs", "/redoc", "/openapi.json")):
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; connect-src 'self' http://localhost:8000 http://127.0.0.1:8000; "
                "frame-ancestors 'none'; base-uri 'self'; form-action 'self';",
            )
        if settings.app_env == "production":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response

    @app.get("/api/v1/health", tags=["Sistema"])
    def health():
        return {
            "status": "ok",
            "app": settings.app_name,
            "version": settings.app_version,
            "deployment_mode": settings.deployment_mode,
            "storage_backend": settings.storage_backend,
            "ai_provider": settings.ai_provider,
        }

    app.include_router(auth.router)
    app.include_router(tenant.router)
    app.include_router(frameworks.router)
    app.include_router(audits.router)
    app.include_router(evidences.router)
    app.include_router(reports.router)
    app.include_router(analyzer.router)
    app.include_router(ai_config.router)
    app.include_router(storage_config.router)
    app.include_router(privacy.router)
    app.include_router(licensing.router)
    app.include_router(email_shield.router)
    app.include_router(tech_audit.router)
    app.include_router(support.router)
    app.include_router(audit_logs.router)

    # Serve compiled React SPA automatically when present (ideal for single-service Render deploy)
    frontend_dist = Path(__file__).resolve().parents[2] / "frontend" / "dist"
    if frontend_dist.is_dir():
        assets_dir = frontend_dist / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str):
            candidate = (frontend_dist / full_path).resolve()
            if full_path and frontend_dist in candidate.parents and candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(frontend_dist / "index.html"))

    return app


app = create_app()
