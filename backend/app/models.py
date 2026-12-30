"""SQLAlchemy 2.0 Multi-Tenant SaaS ORM models for Urraka."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


SAAS_PLANS: dict[str, dict[str, int | str]] = {
    "free": {
        "label": "Starter Free",
        "price_eur": 0,
        "max_audits": 5,
        "max_storage_mb": 100,
        "max_members": 5,
        "ai_monthly_quota": 30,
    },
    "pro": {
        "label": "Professional",
        "price_eur": 49,
        "max_audits": 30,
        "max_storage_mb": 2048,
        "max_members": 20,
        "ai_monthly_quota": 300,
    },
    "enterprise": {
        "label": "Enterprise / Self-Hosted",
        "price_eur": 199,
        "max_audits": 500,
        "max_storage_mb": 51200,
        "max_members": 250,
        "ai_monthly_quota": 5000,
    },
}


class Tenant(Base):
    """Multi-tenant SaaS organization/workspace with plan limits, billing & usage metering."""

    __tablename__ = "tenants"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    plan: Mapped[str] = mapped_column(String(24), default="free", nullable=False)  # free | pro | enterprise
    subscription_status: Mapped[str] = mapped_column(
        String(24), default="active", nullable=False
    )  # active | trialing | past_due | canceled
    billing_provider: Mapped[str] = mapped_column(
        String(24), default="sandbox", nullable=False
    )  # stripe | sandbox | invoice
    stripe_customer_id: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    stripe_subscription_id: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    max_audits: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    max_storage_mb: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    max_members: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    ai_monthly_quota: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    ai_used_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=365, nullable=False)
    report_branding_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    users: Mapped[list["User"]] = relationship(back_populates="tenant", cascade="all, delete-orphan")
    audits: Mapped[list["AuditProject"]] = relationship(back_populates="tenant", cascade="all, delete-orphan")
    storage_config: Mapped["TenantStorageConfig | None"] = relationship(
        back_populates="tenant", cascade="all, delete-orphan", uselist=False
    )


class TenantStorageConfig(Base):
    """Per-tenant Data Sovereignty & BYOS storage configuration (Zero-Leakage)."""

    __tablename__ = "tenant_storage_configs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    # saas_cloud | browser_local | local_agent | byos_s3
    mode: Mapped[str] = mapped_column(String(24), default="saas_cloud", nullable=False)
    # For local_agent mode (user's own PC or on-premise corporate server)
    local_agent_url: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    local_agent_token_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    local_agent_token_hint: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    # For byos_s3 mode (client's own MinIO / S3 / Cloudflare R2 / Supabase)
    s3_endpoint_url: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    s3_bucket_name: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    s3_region: Mapped[str] = mapped_column(String(64), default="auto", nullable=False)
    s3_access_key_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    s3_secret_key_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    s3_key_hint: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    prompt_on_login: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_status: Mapped[str] = mapped_column(String(32), default="ready", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tenant: Mapped["Tenant"] = relationship(back_populates="storage_config")


class PrivacyConsent(Base):
    """RGPD Art. 7 verifiable consent registry per user."""

    __tablename__ = "privacy_consents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    policy_version: Mapped[str] = mapped_column(String(32), default="v2.0-2026", nullable=False)
    purpose: Mapped[str] = mapped_column(String(80), nullable=False)  # core_service | ai_processing | local_sovereignty
    granted: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    organization: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    role: Mapped[str] = mapped_column(String(32), default="auditor", nullable=False)  # owner | admin | dpo | auditor | viewer
    is_platform_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    verification_code_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    verification_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mfa_secret_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mfa_recovery_codes_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    password_reset_token_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    password_reset_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    password_reset_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    password_reset_completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    avatar_data: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    tenant: Mapped["Tenant"] = relationship(back_populates="users")
    audits: Mapped[list["AuditProject"]] = relationship(back_populates="owner")
    ai_config: Mapped["UserAIConfig | None"] = relationship(
        back_populates="user", cascade="all, delete-orphan", uselist=False
    )


class UserAIConfig(Base):
    """Per-user BYOAI configuration (Online: Gemini/OpenAI/Custom OR Local: Ollama/LM Studio)."""

    __tablename__ = "user_ai_configs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    mode: Mapped[str] = mapped_column(String(20), default="builtin", nullable=False)  # builtin | online | local
    provider: Mapped[str] = mapped_column(
        String(32), default="builtin", nullable=False
    )  # builtin | gemini | openai | openai_compatible | ollama | lmstudio
    endpoint_url: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    model_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    api_key_encrypted: Mapped[str] = mapped_column(Text, default="", nullable=False)
    api_key_hint: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    prompt_on_login: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_status: Mapped[str] = mapped_column(String(32), default="unverified", nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    user: Mapped["User"] = relationship(back_populates="ai_config")


class Framework(Base):
    __tablename__ = "frameworks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    version: Mapped[str] = mapped_column(String(60), nullable=False)
    jurisdiction: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)

    controls: Mapped[list["ControlTemplate"]] = relationship(
        back_populates="framework", cascade="all, delete-orphan", order_by="ControlTemplate.code"
    )


class ControlTemplate(Base):
    __tablename__ = "control_templates"
    __table_args__ = (UniqueConstraint("framework_id", "code", name="uq_framework_control_code"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    framework_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("frameworks.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    domain: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    guidance: Mapped[str] = mapped_column(Text, nullable=False)
    expected_evidence: Mapped[str] = mapped_column(Text, nullable=False)
    criticality: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)

    framework: Mapped["Framework"] = relationship(back_populates="controls")


class AuditProject(Base):
    __tablename__ = "audit_projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    framework_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("frameworks.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    framework_codes_csv: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    name: Mapped[str] = mapped_column(String(180), nullable=False)
    organization: Mapped[str] = mapped_column(String(180), nullable=False)
    scope: Mapped[str] = mapped_column(Text, default="", nullable=False)
    auditor_lead: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="in_progress", nullable=False)
    executive_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    tenant: Mapped["Tenant"] = relationship(back_populates="audits")
    owner: Mapped["User | None"] = relationship(back_populates="audits")
    framework: Mapped["Framework"] = relationship()
    controls: Mapped[list["AuditControl"]] = relationship(
        back_populates="audit", cascade="all, delete-orphan", order_by="AuditControl.code"
    )
    document_analyses: Mapped[list["DocumentAnalysis"]] = relationship(
        back_populates="audit", cascade="all, delete-orphan", order_by="DocumentAnalysis.created_at.desc()"
    )


class AuditControl(Base):
    __tablename__ = "audit_controls"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    audit_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("audit_projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    template_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("control_templates.id", ondelete="SET NULL"), nullable=True
    )
    framework_code: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    code: Mapped[str] = mapped_column(String(40), nullable=False)
    domain: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    guidance: Mapped[str] = mapped_column(Text, default="", nullable=False)
    expected_evidence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    criticality: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)

    status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False)
    maturity_level: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    findings: Mapped[str] = mapped_column(Text, default="", nullable=False)
    recommendations: Mapped[str] = mapped_column(Text, default="", nullable=False)
    field_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    responsible: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    audit: Mapped["AuditProject"] = relationship(back_populates="controls")
    evidences: Mapped[list["Evidence"]] = relationship(
        back_populates="audit_control", cascade="all, delete-orphan", order_by="Evidence.uploaded_at.desc()"
    )


class Evidence(Base):
    __tablename__ = "evidences"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    audit_control_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("audit_controls.id", ondelete="CASCADE"), index=True, nullable=False
    )
    uploaded_by_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_key: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    storage_backend: Mapped[str] = mapped_column(String(24), nullable=False)  # database|local|s3|byos_s3|local_agent|browser_local
    external_ref: Mapped[str] = mapped_column(String(255), default="", nullable=False)  # local_file_id or client-local path label
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_kind: Mapped[str] = mapped_column(String(20), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(180), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    source: Mapped[str] = mapped_column(String(24), default="web", nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    audit_control: Mapped["AuditControl"] = relationship(back_populates="evidences")
    blob: Mapped["EvidenceBlob | None"] = relationship(
        back_populates="evidence", cascade="all, delete-orphan", uselist=False, lazy="select"
    )


class EvidenceBlob(Base):
    """Binary storage table for Render+Neon zero-extra-service persistence."""

    __tablename__ = "evidence_blobs"

    evidence_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("evidences.id", ondelete="CASCADE"), primary_key=True
    )
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)

    evidence: Mapped["Evidence"] = relationship(back_populates="blob")


class DocumentAnalysis(Base):
    """Compact structured digest & AI synthesis of massive audit files (55,000+ pages)."""

    __tablename__ = "document_analyses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    audit_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("audit_projects.id", ondelete="CASCADE"), index=True, nullable=False
    )
    uploaded_by_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_format: Mapped[str] = mapped_column(String(20), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    total_units: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    units_scanned: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    unit_label: Mapped[str] = mapped_column(String(20), default="páginas", nullable=False)
    relevant_hits_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    pii_redacted_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    processing_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    provider_used: Mapped[str] = mapped_column(String(80), default="nerdix-compliance-engine", nullable=False)
    ai_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    extracted_findings_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    mapped_controls_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    audit: Mapped["AuditProject"] = relationship(back_populates="document_analyses")


class IssuedLicense(Base):
    """Vendor-side registry of Ed25519 signed licenses for Self-Hosted enterprise clients."""

    __tablename__ = "issued_licenses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    issued_by_tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    customer_name: Mapped[str] = mapped_column(String(180), nullable=False)
    customer_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    plan: Mapped[str] = mapped_column(String(24), default="pro", nullable=False)  # trial | pro | enterprise
    max_users: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    max_audits: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    grace_days: Mapped[int] = mapped_column(Integer, default=7, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)  # active | revoked
    license_token: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_heartbeat_ip: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    last_instance_version: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ServerLicenseState(Base):
    """Self-hosted instance local state storing the activated Ed25519 license & heartbeat cache."""

    __tablename__ = "server_license_state"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default="primary")
    license_token: Mapped[str] = mapped_column(Text, default="", nullable=False)
    last_online_status: Mapped[str] = mapped_column(String(32), default="unverified", nullable=False)
    last_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class EmailSecurityAlert(Base):
    """Tenant-isolated suspicious email / phishing inspection alerts (PII-redacted)."""

    __tablename__ = "email_security_alerts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    audit_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("audit_projects.id", ondelete="SET NULL"), index=True, nullable=True
    )
    source: Mapped[str] = mapped_column(String(24), default="manual", nullable=False)  # manual | eml | imap
    subject: Mapped[str] = mapped_column(String(300), default="(Sin asunto)", nullable=False)
    sender_display: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    reply_to: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    risk_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)  # 0..100
    verdict: Mapped[str] = mapped_column(String(24), default="safe", nullable=False)  # safe | suspicious | phishing
    auth_status_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    indicators_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    suspicious_urls_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    nerdix_explanation: Mapped[str] = mapped_column(Text, default="", nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mapped_controls_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)


class SupportTicket(Base):
    """Tenant-isolated Help & Support tickets with optional SMTP dispatch."""

    __tablename__ = "support_tickets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), index=True, nullable=True
    )
    user_email: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(48), default="soporte_tecnico", nullable=False)
    priority: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)
    subject: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False)  # open | in_progress | resolved
    email_delivery_mode: Mapped[str] = mapped_column(String(32), default="local_simulated", nullable=False)
    replies_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class BillingInvoice(Base):
    """Subscription checkout / payment receipts per tenant (Stripe or Sandbox simulation)."""

    __tablename__ = "billing_invoices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    invoice_number: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    plan: Mapped[str] = mapped_column(String(24), nullable=False)
    amount_eur: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="EUR", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="paid", nullable=False)  # paid | pending | failed | refunded
    provider: Mapped[str] = mapped_column(String(24), default="sandbox", nullable=False)  # stripe | sandbox
    provider_session_id: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)


class OsintReport(Base):
    """Tenant-isolated passive OSINT public domain intelligence reports."""

    __tablename__ = "osint_reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    audit_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("audit_projects.id", ondelete="SET NULL"), index=True, nullable=True
    )
    created_by_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    domain: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    grade: Mapped[str] = mapped_column(String(32), default="Aceptable", nullable=False)
    provider_used: Mapped[str] = mapped_column(String(64), default="nerdix-osint-engine", nullable=False)
    nerdix_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    report_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)


class Vulnerability(Base):
    """Tenant-isolated Vulnerability Register with automatic classification, prioritization & Nerdix remediation."""

    __tablename__ = "vulnerabilities"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("tenants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    audit_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("audit_projects.id", ondelete="SET NULL"), index=True, nullable=True
    )
    created_by_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(220), nullable=False)
    asset_name: Mapped[str] = mapped_column(String(160), default="Sistema Corporativo", nullable=False)
    cve_id: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    category: Mapped[str] = mapped_column(String(48), default="servidor_config", nullable=False)
    severity: Mapped[str] = mapped_column(String(20), default="high", nullable=False)  # critical | high | medium | low
    cvss_score: Mapped[int] = mapped_column(Integer, default=75, nullable=False)  # stored as x10 (e.g. 75 => 7.5)
    exploitability: Mapped[str] = mapped_column(String(20), default="medium", nullable=False)  # high | medium | low
    business_impact: Mapped[str] = mapped_column(String(20), default="high", nullable=False)  # high | medium | low
    priority_score: Mapped[int] = mapped_column(Integer, default=75, nullable=False)  # 0..100
    priority_rank: Mapped[str] = mapped_column(String(32), default="P2 - Alta (7 días)", nullable=False)
    status: Mapped[str] = mapped_column(
        String(24), default="open", nullable=False
    )  # open | in_progress | mitigated | resolved | accepted_risk
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    remediation_plan: Mapped[str] = mapped_column(Text, default="", nullable=False)
    responsible: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    due_date: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    mapped_controls_csv: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="manual", nullable=False)
    provider_used: Mapped[str] = mapped_column(String(64), default="nerdix-vuln-engine", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AuditLog(Base):
    """Immutable tenant-isolated security & compliance activity log."""

    __tablename__ = "audit_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    tenant_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    user_id: Mapped[str | None] = mapped_column(String(36), index=True, nullable=True)
    user_email: Mapped[str] = mapped_column(String(255), default="anonymous", nullable=False)
    action: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    resource_type: Mapped[str] = mapped_column(String(60), nullable=False)
    resource_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    details: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
