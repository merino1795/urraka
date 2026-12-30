export type ControlStatus = 'pending' | 'compliant' | 'partial' | 'non_compliant' | 'not_applicable';
export type AuditStatus = 'draft' | 'in_progress' | 'review' | 'completed';
export type SaaSPlan = 'free' | 'pro' | 'enterprise';
export type MemberRole = 'admin' | 'dpo' | 'auditor' | 'viewer';
export type StorageMode = 'saas_cloud' | 'browser_local' | 'local_agent' | 'byos_s3';
export type AIMode = 'builtin' | 'online' | 'local';
export type AIProviderType = 'builtin' | 'gemini' | 'openai' | 'openai_compatible' | 'ollama' | 'lmstudio';

export interface User {
  id: string;
  tenant_id: string;
  email: string;
  full_name: string;
  organization: string;
  role: 'owner' | 'admin' | 'dpo' | 'auditor' | 'viewer';
  is_platform_admin?: boolean;
  email_verified: boolean;
  mfa_enabled: boolean;
  avatar_data?: string;
  is_active: boolean;
  created_at: string;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  mfa_required?: boolean;
  mfa_challenge_token?: string;
  email_delivery_mode?: string;
  demo_verification_code?: string;
  user: User | null;
}

export interface MFASetup {
  secret: string;
  otpauth_uri: string;
  qr_svg_data_uri: string;
}

export interface SupportTicketReply {
  id: string;
  author_name: string;
  author_email: string;
  is_admin: boolean;
  message: string;
  email_delivery_mode: string;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  tenant_id?: string;
  organization_name?: string;
  user_name?: string;
  user_email: string;
  category: string;
  priority: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | string;
  email_delivery_mode: string;
  replies?: SupportTicketReply[];
  created_at: string;
  updated_at?: string | null;
}

export interface TenantUsage {
  audits_used: number;
  members_used: number;
  storage_used_mb: number;
  ai_used_count: number;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  plan: SaaSPlan;
  plan_label: string;
  subscription_status?: string;
  billing_provider?: string;
  current_period_end?: string | null;
  max_audits: number;
  max_storage_mb: number;
  max_members: number;
  ai_monthly_quota: number;
  created_at: string;
  usage: TenantUsage;
}

export interface Framework {
  id: string;
  code: string;
  name: string;
  version: string;
  jurisdiction: string;
  description: string;
  control_count: number;
}

export interface Evidence {
  id: string;
  audit_control_id: string;
  original_filename: string;
  storage_backend: string;
  external_ref?: string;
  mime_type: string;
  file_kind: 'image' | 'document';
  size_bytes: number;
  sha256_hash: string;
  title: string;
  notes: string;
  source: 'web' | 'mobile';
  uploaded_at: string;
}

export interface EvidenceIntegrity {
  evidence_id: string;
  original_filename: string;
  expected_sha256: string;
  actual_sha256: string;
  intact: boolean;
}

export interface AuditControl {
  id: string;
  audit_id: string;
  framework_code: string;
  code: string;
  domain: string;
  title: string;
  description: string;
  guidance: string;
  expected_evidence: string;
  criticality: 'low' | 'medium' | 'high' | 'critical';
  status: ControlStatus;
  maturity_level: number;
  findings: string;
  recommendations: string;
  field_notes: string;
  responsible: string;
  updated_at: string;
  evidences: Evidence[];
}

export interface DomainStat {
  domain: string;
  total: number;
  compliant: number;
  partial: number;
  non_compliant: number;
  pending: number;
  not_applicable: number;
  compliance_rate: number;
}

export interface AuditStats {
  total_controls: number;
  compliant: number;
  partial: number;
  non_compliant: number;
  pending: number;
  not_applicable: number;
  evidence_count: number;
  compliance_rate: number;
  avg_maturity: number;
  by_domain: DomainStat[];
}

export interface AuditProject {
  id: string;
  owner_id: string;
  framework_id: string;
  framework_code: string;
  framework_codes: string[];
  framework_name: string;
  name: string;
  organization: string;
  scope: string;
  auditor_lead: string;
  status: AuditStatus;
  executive_summary: string;
  created_at: string;
  updated_at: string;
  stats: AuditStats;
  controls?: AuditControl[];
}

export interface AIDraftControlResponse {
  provider_used: string;
  findings: string;
  recommendations: string;
  suggested_status: ControlStatus;
  suggested_maturity: number;
}

export type ReportTemplateStyle = 'executive' | 'corporate' | 'technical';
export type ReportPageSize = 'A4' | 'LETTER';
export type ReportOrientation = 'portrait' | 'landscape';

export interface ReportBrandingConfig {
  company_logo_data: string;
  report_template: ReportTemplateStyle;
  page_size: ReportPageSize;
  orientation: ReportOrientation;
  primary_color: string;
  accent_color: string;
  watermark_enabled: boolean;
  watermark_text: string;
  watermark_opacity: number;
  confidentiality_label: string;
  header_text: string;
  footer_text: string;
  show_urraka_branding: boolean;
  include_cover_page: boolean;
  include_executive_summary: boolean;
  include_domain_breakdown: boolean;
  include_evidence_images: boolean;
  include_evidence_hashes: boolean;
  include_massive_analyses: boolean;
}

export type ReportBrandingUpdate = Partial<Omit<ReportBrandingConfig, 'company_logo_data'>>;

export interface UserAIConfig {
  mode: AIMode;
  provider: AIProviderType;
  endpoint_url: string;
  model_name: string;
  has_api_key: boolean;
  api_key_hint: string;
  prompt_on_login: boolean;
  local_warning: string;
  last_status: string;
  last_verified_at: string | null;
}

export interface AITestConnectionResponse {
  reachable: boolean;
  provider: string;
  message: string;
  detected_models: string[];
  latency_ms: number;
}

export interface ExtractedFinding {
  category: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  location: string;
  snippet: string;
  matched_control_codes: string[];
}

export interface MappedControlSuggestion {
  control_code: string;
  control_title: string;
  hit_count: number;
  suggested_status: ControlStatus;
  summary_note: string;
}

export interface DocumentAnalysis {
  id: string;
  audit_id: string;
  original_filename: string;
  file_format: string;
  size_bytes: number;
  sha256_hash: string;
  total_units: number;
  units_scanned: number;
  unit_label: string;
  relevant_hits_count: number;
  pii_redacted_count: number;
  processing_ms: number;
  provider_used: string;
  ai_summary: string;
  extracted_findings: ExtractedFinding[];
  mapped_controls: MappedControlSuggestion[];
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  user_email: string;
  action: string;
  resource_type: string;
  resource_id: string;
  ip_address: string;
  details: string;
  created_at: string;
}

export interface TenantStorageConfig {
  mode: StorageMode;
  local_agent_url: string;
  has_local_agent_token: boolean;
  local_agent_token_hint: string;
  s3_endpoint_url: string;
  s3_bucket_name: string;
  s3_region: string;
  has_s3_credentials: boolean;
  s3_key_hint: string;
  prompt_on_login: boolean;
  sovereignty_notice: string;
  last_status: string;
}

export interface StorageTestResponse {
  reachable: boolean;
  mode: string;
  message: string;
  latency_ms: number;
}

export interface PrivacyConsent {
  id: string;
  policy_version: string;
  purpose: 'core_service' | 'ai_processing' | 'local_sovereignty';
  granted: boolean;
  recorded_at: string;
}

export interface PrivacySummary {
  user: User;
  retention_days: number;
  storage_mode: string;
  ai_mode: string;
  consents: PrivacyConsent[];
  rgpd_rights: string[];
}

export interface LicenseStatus {
  deployment_mode: 'saas_demo' | 'self_hosted';
  valid: boolean;
  state: string;
  message: string;
  days_remaining: number;
  vendor_public_key: string;
  payload: Record<string, unknown> | null;
}

export interface IssuedLicense {
  id: string;
  customer_name: string;
  customer_email: string;
  plan: 'trial' | 'pro' | 'enterprise';
  max_users: number;
  max_audits: number;
  grace_days: number;
  status: 'active' | 'revoked';
  license_token: string;
  expires_at: string;
  last_heartbeat_at: string | null;
  last_heartbeat_ip: string;
  last_instance_version: string;
  created_at: string;
}

export interface ControlGapReason {
  control_id: string;
  code: string;
  title: string;
  domain: string;
  criticality: string;
  status: string;
  maturity_level: number;
  evidence_count: number;
  why_not_compliant: string;
  action_required: string;
}

export interface FrameworkGap {
  framework_code: string;
  framework_name: string;
  total_controls: number;
  compliant: number;
  partial: number;
  non_compliant: number;
  pending: number;
  not_applicable: number;
  compliance_rate: number;
  fully_compliant: boolean;
  summary_verdict: string;
  gaps: ControlGapReason[];
}

export interface AuditGapAnalysis {
  audit_id: string;
  audit_name: string;
  overall_compliance_rate: number;
  all_frameworks_compliant: boolean;
  frameworks_total: number;
  frameworks_incomplete: number;
  by_framework: FrameworkGap[];
}

export interface EmailAlert {
  id: string;
  audit_id: string | null;
  source: string;
  subject: string;
  sender_display: string;
  reply_to: string;
  risk_score: number;
  verdict: 'safe' | 'suspicious' | 'phishing';
  auth_status: { spf?: string; dkim?: string; dmarc?: string };
  indicators: { severity: string; code: string; detail: string }[];
  suspicious_urls: string[];
  nerdix_explanation: string;
  recommended_action: string;
  mapped_controls: string[];
  created_at: string;
}

export interface TechAuditFinding {
  port: number;
  service: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  cves: string[];
  detail: string;
  patch_verification: string;
  remediation: string;
  mapped_controls: string[];
}

export interface TechAuditResult {
  asset_name: string;
  services_parsed: number;
  findings_count: number;
  critical_count: number;
  high_count: number;
  findings: TechAuditFinding[];
  nerdix_summary: string;
}

export interface ConfigAuditFinding {
  rule_id: string;
  line: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  title: string;
  line_preview: string;
  plain_risk: string;
  secure_fix: string;
  mapped_controls: string[];
}

export interface ConfigAuditResult {
  filename: string;
  detected_type: string;
  lines_scanned: number;
  score: number;
  grade: string;
  findings_count: number;
  critical_count: number;
  high_count: number;
  secrets_redacted_count: number;
  findings: ConfigAuditFinding[];
  mapped_controls: string[];
  nerdix_summary: string;
  provider_used: string;
}

export interface ConfigBundleFileSummary {
  filename: string;
  detected_type: string;
  lines_scanned: number;
  score: number;
  grade: string;
  findings_count: number;
  critical_count: number;
  high_count: number;
}

export interface ConfigBundleAuditResult {
  server_name: string;
  os_info: string;
  files_scanned: number;
  lines_scanned: number;
  score: number;
  grade: string;
  findings_count: number;
  critical_count: number;
  high_count: number;
  secrets_redacted_count: number;
  file_summaries: ConfigBundleFileSummary[];
  findings: (ConfigAuditFinding & { filename: string })[];
  mapped_controls: string[];
  nerdix_summary: string;
  provider_used: string;
}

export interface LocalHostPosture {
  hostname: string;
  os: string;
  read_only_check: boolean;
  total_listening_ports: number;
  network_exposed_ports: number;
  ports: { bind: string; port: number; exposed_network: boolean }[];
  note: string;
}

export interface LocalSecretScanResult {
  scanned_directory: string;
  scanned_files: number;
  exposures_found: number;
  exposures: { file: string; line: number; type: string; redacted_preview: string }[];
  privacy_guarantee: string;
}

export interface BillingPlanInfo {
  id: SaaSPlan;
  label: string;
  price_eur: number;
  features: string[];
}

export interface BillingInvoice {
  id: string;
  invoice_number: string;
  plan: string;
  amount_eur: number;
  currency: string;
  status: string;
  provider: string;
  period_end: string | null;
  created_at: string;
}

export interface BillingOverview {
  gateway_mode: 'stripe' | 'sandbox';
  gateway_notice: string;
  current_plan: SaaSPlan;
  subscription_status: string;
  billing_provider: string;
  current_period_end: string | null;
  plans: BillingPlanInfo[];
  invoices: BillingInvoice[];
}

export interface CheckoutStartResponse {
  mode: 'stripe' | 'sandbox';
  session_id: string;
  checkout_url: string;
  plan: 'pro' | 'enterprise';
  plan_label?: string;
  amount_eur: number;
  vat_eur?: number;
  total_eur?: number;
  message: string;
}

export interface PlatformTenantMetrics {
  tenant_id: string;
  organization_name: string;
  slug: string;
  plan: SaaSPlan;
  plan_label: string;
  monthly_price_eur: number;
  subscription_status: 'active' | 'trialing' | 'past_due' | 'canceled';
  billing_provider: string;
  current_period_end: string | null;
  is_active: boolean;
  storage_mode: string;
  total_billed_eur: number;
  resources: {
    audits_used: number;
    max_audits: number;
    members_used: number;
    max_members: number;
    evidences_count: number;
    storage_used_mb: number;
    max_storage_mb: number;
    ai_used_count: number;
    ai_monthly_quota: number;
    massive_analyses_count: number;
  };
  created_at: string;
}

export interface PlatformAdminOverview {
  privacy_wall_guarantee: string;
  summary: {
    total_tenants: number;
    active_paid_subscriptions: number;
    estimated_mrr_eur: number;
    total_audits_count: number;
    total_evidences_count: number;
    total_storage_mb: number;
    total_ai_calls: number;
    total_massive_analyses: number;
  };
  tenants: PlatformTenantMetrics[];
}

export interface OsintFinding {
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  title: string;
  plain_explanation: string;
  recommendation: string;
}

export interface OsintReport {
  id: string;
  audit_id: string | null;
  domain: string;
  score: number;
  grade: string;
  provider_used: string;
  nerdix_summary: string;
  dns: {
    a?: string[];
    aaaa?: string[];
    mx?: string[];
    ns?: string[];
    caa?: string[];
    txt_count?: number;
    spf?: string;
    dmarc?: string;
    dmarc_policy?: string;
    mail_provider?: string;
  };
  rdap: {
    available?: boolean;
    registrar?: string;
    created_at?: string;
    expires_at?: string;
    updated_at?: string;
    statuses?: string[];
  };
  tls: {
    available?: boolean;
    protocol?: string;
    issuer?: string;
    subject_cn?: string;
    not_before?: string;
    not_after?: string;
    days_until_expiry?: number | null;
    san_count?: number;
    san_sample?: string[];
    error?: string;
  };
  http: {
    reachable?: boolean;
    final_url?: string;
    status_code?: number;
    https_enforced?: boolean;
    server_banner?: string;
    powered_by?: string;
    present_headers?: { header: string; description: string; value: string }[];
    missing_headers?: { header: string; description: string; severity: string }[];
    has_security_txt?: boolean;
    has_robots_txt?: boolean;
  };
  subdomains: string[];
  findings: OsintFinding[];
  mapped_controls: string[];
  created_at: string;
}

export type VulnStatus = 'open' | 'in_progress' | 'mitigated' | 'resolved' | 'accepted_risk';
export type VulnCategory =
  | 'red_y_puertos'
  | 'servidor_config'
  | 'aplicacion_web'
  | 'sistema_operativo'
  | 'correo_phishing'
  | 'privacidad_datos'
  | 'acceso_identidad'
  | 'movil_mdm';

export interface VulnerabilityItem {
  id: string;
  audit_id: string | null;
  title: string;
  asset_name: string;
  cve_id: string;
  category: VulnCategory;
  category_label: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  cvss_score: number;
  exploitability: 'high' | 'medium' | 'low';
  business_impact: 'high' | 'medium' | 'low';
  priority_score: number;
  priority_rank: string;
  status: VulnStatus;
  description: string;
  remediation_plan: string;
  responsible: string;
  due_date: string;
  mapped_controls: string[];
  source: string;
  provider_used: string;
  created_at: string;
  updated_at: string;
}

export interface VulnerabilityListResponse {
  summary: {
    total: number;
    open_or_in_progress: number;
    urgent_p1_open: number;
    resolved_or_mitigated: number;
  };
  items: VulnerabilityItem[];
}
