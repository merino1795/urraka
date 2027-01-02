"""Strict Pydantic v2 schemas for Urraka API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# --- Auth ---
class UserRegister(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    organization: str = Field(default="", max_length=160)
    password: str = Field(min_length=12, max_length=128)


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str = Field(default="", max_length=2048)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ForgotPasswordResponse(BaseModel):
    message: str
    email_delivery_mode: str = ""
    expires_minutes: int
    cooldown_hours: int
    cooldown_active: bool = False
    demo_reset_url: str = ""


class ResetTokenInspectResponse(BaseModel):
    valid: bool
    mfa_required: bool = False
    email_masked: str = ""
    expires_in_minutes: int = 0
    message: str = ""


class ResetPasswordConfirmRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=12, max_length=128)
    mfa_code: str = Field(default="", max_length=16)


class UserProfileUpdate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    tenant_id: str
    email: str
    full_name: str
    organization: str
    role: str
    is_platform_admin: bool = False
    email_verified: bool = False
    mfa_enabled: bool = False
    avatar_data: str = ""
    is_active: bool
    created_at: datetime


class VerifyEmailRequest(BaseModel):
    code: str = Field(min_length=6, max_length=12)


class MFACodeRequest(BaseModel):
    code: str = Field(min_length=6, max_length=16)


class MFADisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=16)


class MFALoginVerifyRequest(BaseModel):
    mfa_challenge_token: str = Field(min_length=16)
    code: str = Field(min_length=6, max_length=16)


class MFASetupOut(BaseModel):
    secret: str
    otpauth_uri: str
    qr_svg_data_uri: str


class MFAEnableOut(BaseModel):
    mfa_enabled: bool
    recovery_codes: list[str]


# --- Multi-Tenant SaaS ---
SaaSPlan = Literal["free", "pro", "enterprise"]
MemberRole = Literal["admin", "dpo", "auditor", "viewer"]
StorageMode = Literal["saas_cloud", "browser_local", "local_agent", "byos_s3"]


class TenantUsageOut(BaseModel):
    audits_used: int
    members_used: int
    storage_used_mb: float
    ai_used_count: int


class TenantOut(BaseModel):
    id: str
    name: str
    slug: str
    plan: str
    plan_label: str
    subscription_status: str = "active"
    billing_provider: str = "sandbox"
    current_period_end: datetime | None = None
    max_audits: int
    max_storage_mb: int
    max_members: int
    ai_monthly_quota: int
    created_at: datetime
    usage: TenantUsageOut


class TenantPlanUpdate(BaseModel):
    plan: SaaSPlan


class TenantUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=160)


class TenantMemberCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=120)
    role: MemberRole = "auditor"
    password: str = Field(min_length=12, max_length=128)


class TenantMemberUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    role: MemberRole | None = None
    is_active: bool | None = None
    new_password: str | None = Field(default=None, min_length=12, max_length=128)


class TokenPair(BaseModel):
    access_token: str = ""
    refresh_token: str = ""
    token_type: str = "bearer"
    mfa_required: bool = False
    mfa_challenge_token: str = ""
    email_delivery_mode: str = ""
    demo_verification_code: str = ""
    user: UserOut | None = None


# --- Frameworks ---
class ControlTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    code: str
    domain: str
    title: str
    description: str
    guidance: str
    expected_evidence: str
    criticality: str


class FrameworkOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    code: str
    name: str
    version: str
    jurisdiction: str
    description: str
    control_count: int = 0


class FrameworkDetailOut(FrameworkOut):
    controls: list[ControlTemplateOut] = []


# --- Evidences ---
class EvidenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    audit_control_id: str
    original_filename: str
    storage_backend: str
    external_ref: str = ""
    mime_type: str
    file_kind: str
    size_bytes: int
    sha256_hash: str
    title: str
    notes: str
    source: str
    uploaded_at: datetime


class EvidenceIntegrityOut(BaseModel):
    evidence_id: str
    original_filename: str
    expected_sha256: str
    actual_sha256: str
    intact: bool


class ExternalEvidenceRegister(BaseModel):
    """Register metadata + SHA-256 of an evidence kept 100% on user's own PC/server (Zero-Leakage)."""

    storage_backend: Literal["local_agent", "browser_local"]
    external_ref: str = Field(min_length=1, max_length=255)
    original_filename: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(min_length=3, max_length=120, pattern=r"^[a-zA-Z0-9.+_-]+/[a-zA-Z0-9.+_-]+$")
    file_kind: Literal["image", "document"]
    size_bytes: int = Field(ge=1)
    sha256_hash: str = Field(min_length=64, max_length=64, pattern=r"^[a-fA-F0-9]{64}$")
    title: str = Field(default="", max_length=180)
    notes: str = Field(default="", max_length=4000)
    source: Literal["web", "mobile"] = "web"


class EdgeAnalysisRegister(BaseModel):
    """Register PII-redacted digest produced locally by Local Agent or Browser (0 raw bytes uploaded)."""

    original_filename: str = Field(min_length=1, max_length=255)
    file_format: str = Field(min_length=1, max_length=20)
    size_bytes: int = Field(ge=1)
    sha256_hash: str = Field(min_length=64, max_length=64)
    units_scanned: int = Field(ge=1)
    unit_label: str = Field(default="páginas", max_length=20)
    relevant_hits_count: int = Field(ge=0)
    pii_redacted_count: int = Field(ge=0)
    processing_ms: int = Field(ge=0)
    extracted_findings: list["ExtractedFindingItem"] = []
    user_focus: str = Field(default="", max_length=500)


# --- Audit Controls ---
ControlStatus = Literal["pending", "compliant", "partial", "non_compliant", "not_applicable"]
AuditStatus = Literal["draft", "in_progress", "review", "completed"]


class AuditControlOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    audit_id: str
    framework_code: str = ""
    code: str
    domain: str
    title: str
    description: str
    guidance: str
    expected_evidence: str
    criticality: str
    status: str
    maturity_level: int
    findings: str
    recommendations: str
    field_notes: str
    responsible: str
    updated_at: datetime
    evidences: list[EvidenceOut] = []


class AuditControlUpdate(BaseModel):
    status: ControlStatus | None = None
    maturity_level: int | None = Field(default=None, ge=0, le=5)
    findings: str | None = Field(default=None, max_length=6000)
    recommendations: str | None = Field(default=None, max_length=6000)
    field_notes: str | None = Field(default=None, max_length=6000)
    responsible: str | None = Field(default=None, max_length=120)


# --- Audit Projects ---
class AuditProjectCreate(BaseModel):
    framework_code: str | None = Field(default=None, min_length=2, max_length=40)
    framework_codes: list[str] = Field(default_factory=list)
    name: str = Field(min_length=3, max_length=180)
    organization: str = Field(min_length=2, max_length=180)
    scope: str = Field(default="", max_length=4000)
    auditor_lead: str = Field(default="", max_length=120)


class QuestionnaireAnswerItem(BaseModel):
    control_id: str
    answer: Literal["yes", "partial", "no", "na"]
    maturity_level: int | None = Field(default=None, ge=0, le=5)
    notes: str = Field(default="", max_length=2000)


class QuestionnaireSubmitRequest(BaseModel):
    answers: list[QuestionnaireAnswerItem] = Field(min_length=1)


class ControlGapReason(BaseModel):
    control_id: str
    code: str
    title: str
    domain: str
    criticality: str
    status: str
    maturity_level: int
    evidence_count: int
    why_not_compliant: str
    action_required: str


class FrameworkGapOut(BaseModel):
    framework_code: str
    framework_name: str
    total_controls: int
    compliant: int
    partial: int
    non_compliant: int
    pending: int
    not_applicable: int
    compliance_rate: float
    fully_compliant: bool
    summary_verdict: str
    gaps: list[ControlGapReason] = []


class AuditGapAnalysisOut(BaseModel):
    audit_id: str
    audit_name: str
    overall_compliance_rate: float
    all_frameworks_compliant: bool
    frameworks_total: int
    frameworks_incomplete: int
    by_framework: list[FrameworkGapOut] = []


class AuditProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=3, max_length=180)
    organization: str | None = Field(default=None, min_length=2, max_length=180)
    scope: str | None = Field(default=None, max_length=4000)
    auditor_lead: str | None = Field(default=None, max_length=120)
    status: AuditStatus | None = None
    executive_summary: str | None = Field(default=None, max_length=8000)


class DomainStat(BaseModel):
    domain: str
    total: int
    compliant: int
    partial: int
    non_compliant: int
    pending: int
    not_applicable: int
    compliance_rate: float


class AuditStats(BaseModel):
    total_controls: int
    compliant: int
    partial: int
    non_compliant: int
    pending: int
    not_applicable: int
    evidence_count: int
    compliance_rate: float
    avg_maturity: float
    by_domain: list[DomainStat] = []


class AuditProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    owner_id: str
    framework_id: str
    framework_code: str = ""
    framework_codes: list[str] = []
    framework_name: str = ""
    name: str
    organization: str
    scope: str
    auditor_lead: str
    status: str
    executive_summary: str
    created_at: datetime
    updated_at: datetime
    stats: AuditStats | None = None


class AuditProjectDetailOut(AuditProjectOut):
    controls: list[AuditControlOut] = []


# --- AI Assistant ---
class AIDraftControlRequest(BaseModel):
    control_id: str
    extra_context: str = Field(default="", max_length=2000)


class AIDraftControlResponse(BaseModel):
    provider_used: str
    findings: str
    recommendations: str
    suggested_status: ControlStatus
    suggested_maturity: int


class AIDraftSummaryResponse(BaseModel):
    provider_used: str
    executive_summary: str


# --- User BYOAI Config (Local + Online + Dynamic IP Login Check) ---
AIMode = Literal["builtin", "online", "local"]
AIProviderType = Literal["builtin", "gemini", "openai", "openai_compatible", "ollama", "lmstudio"]


class UserAIConfigUpdate(BaseModel):
    mode: AIMode = "builtin"
    provider: AIProviderType = "builtin"
    endpoint_url: str = Field(default="", max_length=500)
    model_name: str = Field(default="", max_length=120)
    api_key: str | None = Field(default=None, max_length=300)
    clear_api_key: bool = False
    prompt_on_login: bool = True


class UserAIConfigOut(BaseModel):
    mode: AIMode
    provider: AIProviderType
    endpoint_url: str
    model_name: str
    has_api_key: bool
    api_key_hint: str
    prompt_on_login: bool
    local_warning: str
    last_status: str
    last_verified_at: datetime | None = None


class AITestConnectionRequest(BaseModel):
    mode: AIMode
    provider: AIProviderType
    endpoint_url: str = Field(default="", max_length=500)
    model_name: str = Field(default="", max_length=120)
    api_key: str | None = Field(default=None, max_length=300)


class AITestConnectionResponse(BaseModel):
    reachable: bool
    provider: str
    message: str
    detected_models: list[str] = []
    latency_ms: int = 0


# --- Data Sovereignty / BYOS Storage Config ---
class TenantStorageConfigUpdate(BaseModel):
    mode: StorageMode = "saas_cloud"
    local_agent_url: str = Field(default="", max_length=500)
    local_agent_token: str | None = Field(default=None, max_length=300)
    s3_endpoint_url: str = Field(default="", max_length=500)
    s3_bucket_name: str = Field(default="", max_length=160)
    s3_region: str = Field(default="auto", max_length=64)
    s3_access_key: str | None = Field(default=None, max_length=300)
    s3_secret_key: str | None = Field(default=None, max_length=300)
    prompt_on_login: bool = True


class TenantStorageConfigOut(BaseModel):
    mode: StorageMode
    local_agent_url: str
    has_local_agent_token: bool
    local_agent_token_hint: str
    s3_endpoint_url: str
    s3_bucket_name: str
    s3_region: str
    has_s3_credentials: bool
    s3_key_hint: str
    prompt_on_login: bool
    sovereignty_notice: str
    last_status: str


class StorageTestResponse(BaseModel):
    reachable: bool
    mode: str
    message: str
    latency_ms: int = 0


# --- RGPD / LOPDGDD Privacy & ARCO-POL ---
class PrivacyConsentCreate(BaseModel):
    purpose: Literal["core_service", "ai_processing", "local_sovereignty"]
    granted: bool
    policy_version: str = Field(default="v2.0-2026", max_length=32)


class PrivacyConsentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    policy_version: str
    purpose: str
    granted: bool
    recorded_at: datetime


class ProfileRectifyRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    organization: str = Field(default="", max_length=160)


class RetentionUpdateRequest(BaseModel):
    retention_days: int = Field(ge=30, le=3650)


class PrivacySummaryOut(BaseModel):
    user: UserOut
    retention_days: int
    storage_mode: str
    ai_mode: str
    consents: list[PrivacyConsentOut] = []
    rgpd_rights: list[str] = []


# --- Massive Document Streaming Analyzer ---
class ExtractedFindingItem(BaseModel):
    category: str
    severity: Literal["critical", "high", "medium", "low"]
    location: str  # e.g., "Página 14230" or "Línea 88410"
    snippet: str
    matched_control_codes: list[str] = []


class MappedControlSuggestion(BaseModel):
    control_code: str
    control_title: str
    hit_count: int
    suggested_status: ControlStatus
    summary_note: str


class DocumentAnalysisOut(BaseModel):
    id: str
    audit_id: str
    original_filename: str
    file_format: str
    size_bytes: int
    sha256_hash: str
    total_units: int
    units_scanned: int
    unit_label: str
    relevant_hits_count: int
    pii_redacted_count: int
    processing_ms: int
    provider_used: str
    ai_summary: str
    extracted_findings: list[ExtractedFindingItem] = []
    mapped_controls: list[MappedControlSuggestion] = []
    created_at: datetime


class ApplyAnalysisResponse(BaseModel):
    updated_controls: int
    control_codes: list[str]


# --- Audit Logs ---
class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    user_email: str
    action: str
    resource_type: str
    resource_id: str
    ip_address: str
    details: str
    created_at: datetime
