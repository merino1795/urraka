import type {
  AIDraftControlResponse,
  AITestConnectionResponse,
  AuditControl,
  AuditGapAnalysis,
  AuditLogEntry,
  AuditProject,
  BillingOverview,
  CheckoutStartResponse,
  ConfigAuditResult,
  ConfigBundleAuditResult,
  ControlStatus,
  DocumentAnalysis,
  EmailAlert,
  Evidence,
  EvidenceIntegrity,
  ExtractedFinding,
  Framework,
  IssuedLicense,
  LicenseStatus,
  LocalHostPosture,
  LocalSecretScanResult,
  MFASetup,
  MemberRole,
  OsintReport,
  PlatformAdminOverview,
  PrivacyConsent,
  PrivacySummary,
  ReportBrandingConfig,
  ReportBrandingUpdate,
  SaaSPlan,
  StorageMode,
  StorageTestResponse,
  SupportTicket,
  TechAuditResult,
  Tenant,
  TenantStorageConfig,
  TokenPair,
  User,
  UserAIConfig,
  VulnCategory,
  VulnStatus,
  VulnerabilityItem,
  VulnerabilityListResponse,
} from './types';

export async function sha256File(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const ACCESS_KEY = 'ng_access_token';
const REFRESH_KEY = 'ng_refresh_token';

export function getStoredTokens() {
  return {
    access: sessionStorage.getItem(ACCESS_KEY) || '',
    refresh: sessionStorage.getItem(REFRESH_KEY) || '',
  };
}

export function setStoredTokens(access: string, refresh: string) {
  sessionStorage.setItem(ACCESS_KEY, access);
  sessionStorage.setItem(REFRESH_KEY, refresh);
}

export function clearStoredTokens() {
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
}

async function rawRequest(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const { access, refresh } = getStoredTokens();
  const headers = new Headers(init.headers || {});
  if (access && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${access}`);
  }
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });

  if (res.status === 401 && retry && refresh && !path.includes('/auth/')) {
    const refreshRes = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    });
    if (refreshRes.ok) {
      const pair: TokenPair = await refreshRes.json();
      setStoredTokens(pair.access_token, pair.refresh_token);
      return rawRequest(path, init, false);
    }
    clearStoredTokens();
  }

  return res;
}

async function jsonRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await rawRequest(path, init);
  if (!res.ok) {
    let msg = `Error HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (typeof data.detail === 'string') msg = data.detail;
      else if (Array.isArray(data.detail)) msg = data.detail.map((d: { msg?: string }) => d.msg).join(' · ');
    } catch {
      // keep default msg
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const api = {
  // Auth
  async register(body: { email: string; full_name: string; organization: string; password: string }) {
    const pair = await jsonRequest<TokenPair>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    setStoredTokens(pair.access_token, pair.refresh_token);
    return pair;
  },
  async login(body: { email: string; password: string }) {
    const pair = await jsonRequest<TokenPair>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    if (!pair.mfa_required && pair.access_token) {
      setStoredTokens(pair.access_token, pair.refresh_token);
    }
    return pair;
  },
  async verifyLoginMfa(mfa_challenge_token: string, code: string) {
    const pair = await jsonRequest<TokenPair>('/api/v1/auth/login/mfa', {
      method: 'POST',
      body: JSON.stringify({ mfa_challenge_token, code }),
    });
    setStoredTokens(pair.access_token, pair.refresh_token);
    return pair;
  },
  verifyEmail: (code: string) =>
    jsonRequest<User>('/api/v1/auth/verify-email', { method: 'POST', body: JSON.stringify({ code }) }),
  resendVerification: () =>
    jsonRequest<{ sent?: boolean; message: string; demo_verification_code?: string }>('/api/v1/auth/resend-verification', {
      method: 'POST',
    }),
  setupMfa: () => jsonRequest<MFASetup>('/api/v1/auth/mfa/setup', { method: 'POST' }),
  enableMfa: (code: string) =>
    jsonRequest<{ mfa_enabled: boolean; recovery_codes: string[] }>('/api/v1/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableMfa: (password: string, code: string) =>
    jsonRequest<{ mfa_enabled: boolean }>('/api/v1/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ password, code }),
    }),
  me: () => jsonRequest<User>('/api/v1/auth/me'),
  updateProfile: (full_name: string) =>
    jsonRequest<User>('/api/v1/auth/me', { method: 'PATCH', body: JSON.stringify({ full_name }) }),
  changePassword: (current_password: string, new_password: string) =>
    jsonRequest<void>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),
  forgotPassword: (email: string) =>
    jsonRequest<{
      message: string;
      email_delivery_mode: string;
      expires_minutes: number;
      cooldown_hours: number;
      cooldown_active?: boolean;
      demo_reset_url?: string;
    }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  inspectResetToken: (token: string) =>
    jsonRequest<{
      valid: boolean;
      mfa_required: boolean;
      email_masked: string;
      expires_in_minutes: number;
      message: string;
    }>(`/api/v1/auth/password-reset/inspect?token=${encodeURIComponent(token)}`),
  confirmPasswordReset: (body: { token: string; new_password: string; mfa_code?: string }) =>
    jsonRequest<{ message: string }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  uploadAvatar: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return jsonRequest<User>('/api/v1/auth/me/avatar', { method: 'POST', body: fd });
  },
  deleteAvatar: () => jsonRequest<User>('/api/v1/auth/me/avatar', { method: 'DELETE' }),

  // Help & Support
  getSupportInfo: () =>
    jsonRequest<{ support_email: string; smtp_configured: boolean; sla_notice: string }>('/api/v1/support/info'),
  listSupportTickets: () => jsonRequest<SupportTicket[]>('/api/v1/support/tickets'),
  createSupportTicket: (body: { category: string; priority: string; subject: string; message: string }) =>
    jsonRequest<SupportTicket>('/api/v1/support/tickets', { method: 'POST', body: JSON.stringify(body) }),
  adminListSupportTickets: (statusFilter: 'all' | 'open' | 'in_progress' | 'resolved' = 'all') =>
    jsonRequest<SupportTicket[]>(`/api/v1/support/admin/tickets?status_filter=${statusFilter}`),
  adminReplySupportTicket: (
    ticketId: string,
    body: { message: string; status?: 'open' | 'in_progress' | 'resolved' }
  ) =>
    jsonRequest<SupportTicket>(`/api/v1/support/admin/tickets/${ticketId}/reply`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminUpdateSupportTicketStatus: (ticketId: string, status: 'open' | 'in_progress' | 'resolved') =>
    jsonRequest<SupportTicket>(`/api/v1/support/admin/tickets/${ticketId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // SaaS Multi-Tenant
  getTenant: () => jsonRequest<Tenant>('/api/v1/tenant'),
  updateTenantName: (name: string) =>
    jsonRequest<Tenant>('/api/v1/tenant', { method: 'PATCH', body: JSON.stringify({ name }) }),
  updatePlan: (plan: SaaSPlan) =>
    jsonRequest<Tenant>('/api/v1/tenant/plan', { method: 'PATCH', body: JSON.stringify({ plan }) }),
  listMembers: () => jsonRequest<User[]>('/api/v1/tenant/members'),
  addMember: (body: { email: string; full_name: string; role: MemberRole; password: string }) =>
    jsonRequest<User>('/api/v1/tenant/members', { method: 'POST', body: JSON.stringify(body) }),
  updateMember: (
    memberId: string,
    body: { full_name?: string; role?: MemberRole; is_active?: boolean; new_password?: string }
  ) =>
    jsonRequest<User>(`/api/v1/tenant/members/${memberId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMember: (memberId: string) =>
    jsonRequest<{ deleted: boolean; message: string }>(`/api/v1/tenant/members/${memberId}`, { method: 'DELETE' }),

  // Frameworks & Audits
  listFrameworks: () => jsonRequest<Framework[]>('/api/v1/frameworks'),
  listAudits: () => jsonRequest<AuditProject[]>('/api/v1/audits'),
  getAudit: (auditId: string) => jsonRequest<AuditProject>(`/api/v1/audits/${auditId}`),
  createAudit: (body: {
    framework_codes: string[];
    name: string;
    organization: string;
    scope: string;
    auditor_lead: string;
  }) => jsonRequest<AuditProject>('/api/v1/audits', { method: 'POST', body: JSON.stringify(body) }),
  getGapAnalysis: (auditId: string) =>
    jsonRequest<AuditGapAnalysis>(`/api/v1/audits/${auditId}/gap-analysis`),
  submitQuestionnaire: (
    auditId: string,
    answers: { control_id: string; answer: 'yes' | 'partial' | 'no' | 'na'; maturity_level?: number; notes: string }[]
  ) =>
    jsonRequest<AuditGapAnalysis>(`/api/v1/audits/${auditId}/questionnaire`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),
  updateAudit: (auditId: string, body: Partial<Pick<AuditProject, 'name' | 'scope' | 'status' | 'executive_summary'>>) =>
    jsonRequest<AuditProject>(`/api/v1/audits/${auditId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAudit: (auditId: string) => jsonRequest<void>(`/api/v1/audits/${auditId}`, { method: 'DELETE' }),

  // Controls
  updateControl: (
    controlId: string,
    body: {
      status?: ControlStatus;
      maturity_level?: number;
      findings?: string;
      recommendations?: string;
      field_notes?: string;
      responsible?: string;
    }
  ) =>
    jsonRequest<AuditControl>(`/api/v1/audits/controls/${controlId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Evidences
  uploadEvidence: (controlId: string, file: File, title: string, notes: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', title);
    fd.append('notes', notes);
    fd.append('source', 'web');
    return jsonRequest<Evidence>(`/api/v1/evidences/controls/${controlId}`, {
      method: 'POST',
      body: fd,
    });
  },
  verifyEvidence: (evidenceId: string) =>
    jsonRequest<EvidenceIntegrity>(`/api/v1/evidences/${evidenceId}/verify`),
  deleteEvidence: (evidenceId: string) =>
    jsonRequest<void>(`/api/v1/evidences/${evidenceId}`, { method: 'DELETE' }),
  async fetchEvidenceBlob(evidenceId: string, inline = false): Promise<Blob> {
    const res = await rawRequest(`/api/v1/evidences/${evidenceId}/download?inline=${inline}`);
    if (!res.ok) throw new Error('No se pudo descargar la evidencia.');
    return res.blob();
  },

  // AI Drafting & Reports
  getReportBranding: () => jsonRequest<ReportBrandingConfig>('/api/v1/reports/branding'),
  updateReportBranding: (body: ReportBrandingUpdate) =>
    jsonRequest<ReportBrandingConfig>('/api/v1/reports/branding', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  uploadReportLogo: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return jsonRequest<ReportBrandingConfig>('/api/v1/reports/branding/logo', {
      method: 'POST',
      body: fd,
    });
  },
  deleteReportLogo: () =>
    jsonRequest<ReportBrandingConfig>('/api/v1/reports/branding/logo', {
      method: 'DELETE',
    }),
  draftControlAI: (controlId: string, extraContext = '') =>
    jsonRequest<AIDraftControlResponse>('/api/v1/reports/ai/draft-control', {
      method: 'POST',
      body: JSON.stringify({ control_id: controlId, extra_context: extraContext }),
    }),
  draftSummaryAI: (auditId: string) =>
    jsonRequest<{ provider_used: string; executive_summary: string }>(`/api/v1/reports/ai/draft-summary/${auditId}`, {
      method: 'POST',
    }),
  async downloadReport(auditId: string, format: 'pdf' | 'docx' | 'markdown', suggestedName: string) {
    const res = await rawRequest(`/api/v1/reports/audits/${auditId}/${format}`);
    if (!res.ok) throw new Error(`No se pudo generar el informe ${format.toUpperCase()}.`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ext = format === 'markdown' ? 'md' : format;
    a.href = url;
    a.download = `${suggestedName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  async downloadCustomReport(
    auditId: string,
    format: 'pdf' | 'docx' | 'markdown',
    options: ReportBrandingUpdate,
    suggestedName: string
  ) {
    const res = await rawRequest(`/api/v1/reports/audits/${auditId}/export`, {
      method: 'POST',
      body: JSON.stringify({ format, options }),
    });
    if (!res.ok) {
      let msg = `No se pudo generar el informe ${format.toUpperCase()}.`;
      try {
        const data = await res.json();
        if (typeof data.detail === 'string') msg = data.detail;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const ext = format === 'markdown' ? 'md' : format;
    a.href = url;
    a.download = `${suggestedName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Massive Document Streaming Analyzer (55,000+ pages)
  listAnalyses: (auditId: string) => jsonRequest<DocumentAnalysis[]>(`/api/v1/analyzer/audits/${auditId}`),
  analyzeMassiveDocument: (auditId: string, file: File, userFocus: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('user_focus', userFocus);
    return jsonRequest<DocumentAnalysis>(`/api/v1/analyzer/audits/${auditId}/analyze`, {
      method: 'POST',
      body: fd,
    });
  },
  applyAnalysisToControls: (analysisId: string) =>
    jsonRequest<{ updated_controls: number; control_codes: string[] }>(`/api/v1/analyzer/${analysisId}/apply`, {
      method: 'POST',
    }),
  deleteAnalysis: (analysisId: string) =>
    jsonRequest<void>(`/api/v1/analyzer/${analysisId}`, { method: 'DELETE' }),

  // BYOAI User Config (Local + Online + Dynamic IP Check)
  getAIConfig: () => jsonRequest<UserAIConfig>('/api/v1/ai-config'),
  saveAIConfig: (body: {
    mode: UserAIConfig['mode'];
    provider: UserAIConfig['provider'];
    endpoint_url: string;
    model_name: string;
    api_key?: string;
    clear_api_key?: boolean;
    prompt_on_login: boolean;
  }) => jsonRequest<UserAIConfig>('/api/v1/ai-config', { method: 'PUT', body: JSON.stringify(body) }),
  testAIConnection: (body: {
    mode: UserAIConfig['mode'];
    provider: UserAIConfig['provider'];
    endpoint_url: string;
    model_name: string;
    api_key?: string;
  }) => jsonRequest<AITestConnectionResponse>('/api/v1/ai-config/test', { method: 'POST', body: JSON.stringify(body) }),

  // Security Audit Logs
  listAuditLogs: () => jsonRequest<AuditLogEntry[]>('/api/v1/audit-logs?limit=60'),

  // Data Sovereignty / BYOS Storage Config
  getStorageConfig: () => jsonRequest<TenantStorageConfig>('/api/v1/storage-config'),
  saveStorageConfig: (body: {
    mode: StorageMode;
    local_agent_url: string;
    local_agent_token?: string;
    s3_endpoint_url: string;
    s3_bucket_name: string;
    s3_region: string;
    s3_access_key?: string;
    s3_secret_key?: string;
    prompt_on_login: boolean;
  }) => jsonRequest<TenantStorageConfig>('/api/v1/storage-config', { method: 'PUT', body: JSON.stringify(body) }),
  testStorageConnection: (body: {
    mode: StorageMode;
    local_agent_url: string;
    local_agent_token?: string;
    s3_endpoint_url: string;
    s3_bucket_name: string;
    s3_region: string;
    s3_access_key?: string;
    s3_secret_key?: string;
    prompt_on_login: boolean;
  }) => jsonRequest<StorageTestResponse>('/api/v1/storage-config/test', { method: 'POST', body: JSON.stringify(body) }),

  // Zero-Leakage External Evidence & Edge Massive Scan Registration
  registerExternalEvidence: (
    controlId: string,
    body: {
      storage_backend: 'local_agent' | 'browser_local';
      external_ref: string;
      original_filename: string;
      mime_type: string;
      file_kind: 'image' | 'document';
      size_bytes: number;
      sha256_hash: string;
      title: string;
      notes: string;
      source: 'web' | 'mobile';
    }
  ) =>
    jsonRequest<Evidence>(`/api/v1/evidences/controls/${controlId}/external`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  registerEdgeAnalysis: (
    auditId: string,
    body: {
      original_filename: string;
      file_format: string;
      size_bytes: number;
      sha256_hash: string;
      units_scanned: number;
      unit_label: string;
      relevant_hits_count: number;
      pii_redacted_count: number;
      processing_ms: number;
      extracted_findings: ExtractedFinding[];
      user_focus: string;
    }
  ) =>
    jsonRequest<DocumentAnalysis>(`/api/v1/analyzer/audits/${auditId}/register-edge`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Direct client-to-Local-Agent calls (raw files NEVER touch the SaaS cloud!)
  async uploadToLocalAgent(agentUrl: string, file: File, controlCode: string, title: string, token = '') {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('control_code', controlCode);
    fd.append('title', title);
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/vault/upload`, { method: 'POST', headers, body: fd });
    if (!res.ok) throw new Error('Error subiendo archivo al Agente Local (verifica que esté encendido).');
    return res.json() as Promise<{
      local_file_id: string;
      original_filename: string;
      mime_type: string;
      file_kind: 'image' | 'document';
      size_bytes: number;
      sha256_hash: string;
    }>;
  },

  async scanMassiveWithLocalAgent(agentUrl: string, file: File, token = '') {
    const fd = new FormData();
    fd.append('file', file);
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/edge/scan-massive`, { method: 'POST', headers, body: fd });
    if (!res.ok) throw new Error('Error escaneando en el Agente Local (verifica que esté encendido).');
    return res.json() as Promise<{
      original_filename: string;
      size_bytes: number;
      sha256_hash: string;
      units_scanned: number;
      unit_label: string;
      relevant_hits_count: number;
      pii_redacted_count: number;
      processing_ms: number;
      extracted_findings: ExtractedFinding[];
    }>;
  },

  // RGPD / LOPDGDD Privacy & ARCO-POL
  getPrivacySummary: () => jsonRequest<PrivacySummary>('/api/v1/privacy/me'),
  recordConsent: (purpose: PrivacyConsent['purpose'], granted: boolean) =>
    jsonRequest<PrivacyConsent>('/api/v1/privacy/consent', {
      method: 'POST',
      body: JSON.stringify({ purpose, granted, policy_version: 'v2.0-2026' }),
    }),
  rectifyProfile: (full_name: string, organization: string) =>
    jsonRequest<User>('/api/v1/privacy/profile', {
      method: 'PATCH',
      body: JSON.stringify({ full_name, organization }),
    }),
  updateRetention: (retention_days: number) =>
    jsonRequest<{ retention_days: number }>('/api/v1/privacy/retention', {
      method: 'PATCH',
      body: JSON.stringify({ retention_days }),
    }),
  exportMyData: () => jsonRequest<Record<string, unknown>>('/api/v1/privacy/export-my-data'),
  deleteMyAccount: (body?: { password?: string; delete_organization?: boolean }) =>
    jsonRequest<{ erased: boolean; organization_erased?: boolean; message: string }>('/api/v1/privacy/delete-my-account', {
      method: 'DELETE',
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),

  // Self-Hosted Ed25519 Licensing & Subscription Control
  getLicenseStatus: (checkRemote = false) =>
    jsonRequest<LicenseStatus>(`/api/v1/licensing/status?check_remote=${checkRemote}`),
  listIssuedLicenses: () => jsonRequest<IssuedLicense[]>('/api/v1/licensing/issued'),
  issueLicense: (body: {
    customer_name: string;
    customer_email: string;
    plan: 'trial' | 'pro' | 'enterprise';
    duration_days: number;
    max_users: number;
    max_audits: number;
  }) => jsonRequest<IssuedLicense>('/api/v1/licensing/issue', { method: 'POST', body: JSON.stringify(body) }),
  revokeLicense: (licenseId: string) =>
    jsonRequest<IssuedLicense>(`/api/v1/licensing/${licenseId}/revoke`, { method: 'POST' }),
  renewLicense: (licenseId: string, extra_days = 365) =>
    jsonRequest<IssuedLicense>(`/api/v1/licensing/${licenseId}/renew`, {
      method: 'POST',
      body: JSON.stringify({ extra_days }),
    }),
  activateLicense: (license_token: string) =>
    jsonRequest<{ activated: boolean; state: string; message: string }>('/api/v1/licensing/activate', {
      method: 'POST',
      body: JSON.stringify({ license_token }),
    }),

  // Email Anti-Phishing Shield
  listEmailAlerts: () => jsonRequest<EmailAlert[]>('/api/v1/email-shield/alerts'),
  analyzeManualEmail: (body: {
    subject: string;
    sender: string;
    reply_to: string;
    headers_text: string;
    body_text: string;
    attachments: string[];
    audit_id?: string | null;
  }) => jsonRequest<EmailAlert>('/api/v1/email-shield/analyze', { method: 'POST', body: JSON.stringify(body) }),
  analyzeEmlFile: (file: File, auditId?: string | null) => {
    const fd = new FormData();
    fd.append('file', file);
    if (auditId) fd.append('audit_id', auditId);
    return jsonRequest<EmailAlert>('/api/v1/email-shield/analyze-eml', { method: 'POST', body: fd });
  },
  scanImapMailbox: (body: {
    imap_host: string;
    imap_port: number;
    username: string;
    password: string;
    folder: string;
    limit: number;
    audit_id?: string | null;
  }) =>
    jsonRequest<{ scanned_count: number; suspicious_count: number; alerts: EmailAlert[] }>(
      '/api/v1/email-shield/imap/scan',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  // Defensive Technical Audit (Authorized Services / CVE Patch Check / Server Config Hardening)
  analyzeServicesInventory: (asset_name: string, inventory_text: string) =>
    jsonRequest<TechAuditResult>('/api/v1/tech-audit/analyze-services', {
      method: 'POST',
      body: JSON.stringify({ asset_name, inventory_text }),
    }),
  analyzeServerConfig: (filename: string, content: string) =>
    jsonRequest<ConfigAuditResult>('/api/v1/tech-audit/analyze-config', {
      method: 'POST',
      body: JSON.stringify({ filename, content }),
    }),
  analyzeServerConfigFile: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return jsonRequest<ConfigAuditResult>('/api/v1/tech-audit/analyze-config-file', {
      method: 'POST',
      body: fd,
    });
  },
  analyzeServerConfigBundle: (body: {
    server_name: string;
    os_info: string;
    secrets_scrubbed_locally?: number;
    files: { filename: string; content: string }[];
  }) =>
    jsonRequest<ConfigBundleAuditResult>('/api/v1/tech-audit/analyze-config-bundle', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  async downloadCollectorScript(platform: 'linux' | 'windows') {
    const res = await rawRequest(`/api/v1/tech-audit/collector-script/${platform}`);
    if (!res.ok) throw new Error('No se pudo descargar el script recolector.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = platform === 'windows' ? 'urraka_config_collector.bat' : 'urraka_config_collector.sh';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
  async scanLocalServerConfigs(agentUrl: string, scanDir: string, includeSystemPaths = true, token = '') {
    const fd = new FormData();
    fd.append('scan_dir', scanDir);
    fd.append('include_system_paths', String(includeSystemPaths));
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/defensive/scan-configs`, {
      method: 'POST',
      headers,
      body: fd,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || 'No se pudo conectar con el Agente Local (verifica que esté encendido).');
    }
    return res.json() as Promise<{
      server_name: string;
      os_info: string;
      scanned_directory: string;
      files_collected: number;
      secrets_scrubbed_locally: number;
      files: { filename: string; content: string }[];
      privacy_guarantee: string;
    }>;
  },

  // Read-only Local Agent defensive checks
  async getLocalHostPosture(agentUrl: string, token = ''): Promise<LocalHostPosture> {
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/defensive/host-posture`, { headers });
    if (!res.ok) throw new Error('Agente Local no disponible (verifica que esté encendido).');
    return res.json();
  },

  async scanLocalPathWithLocalAgent(agentUrl: string, filePath: string, token = '') {
    const fd = new FormData();
    fd.append('file_path', filePath);
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/edge/scan-local-path`, { method: 'POST', headers, body: fd });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || 'Error leyendo archivo gigante en disco desde el Agente Local.');
    }
    return res.json() as Promise<{
      original_filename: string;
      size_bytes: number;
      sha256_hash: string;
      units_scanned: number;
      unit_label: string;
      relevant_hits_count: number;
      pii_redacted_count: number;
      processing_ms: number;
      extracted_findings: ExtractedFinding[];
    }>;
  },

  // Payment Gateway & Subscriptions (Stripe Checkout / Sandbox)
  getBillingOverview: () => jsonRequest<BillingOverview>('/api/v1/billing/plans'),
  startCheckout: (plan: 'pro' | 'enterprise') =>
    jsonRequest<CheckoutStartResponse>('/api/v1/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }),
  confirmSandboxCheckout: (plan: 'pro' | 'enterprise', session_id: string) =>
    jsonRequest<{ activated: boolean; invoice_number: string; tenant: Tenant }>('/api/v1/billing/sandbox/confirm', {
      method: 'POST',
      body: JSON.stringify({ plan, session_id }),
    }),
  cancelSubscription: () =>
    jsonRequest<{ canceled: boolean; tenant: Tenant }>('/api/v1/billing/cancel', { method: 'POST' }),

  // Vulnerability Manager (Register, Classify, Prioritize & Nerdix Remediation)
  listVulnerabilities: (params?: { status?: string; severity?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'all') qs.set('status_filter', params.status);
    if (params?.severity && params.severity !== 'all') qs.set('severity_filter', params.severity);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return jsonRequest<VulnerabilityListResponse>(`/api/v1/vulnerabilities${suffix}`);
  },
  createVulnerability: (body: {
    title: string;
    asset_name: string;
    cve_id?: string;
    category: VulnCategory;
    severity: 'critical' | 'high' | 'medium' | 'low';
    cvss_score?: number | null;
    exploitability: 'high' | 'medium' | 'low';
    business_impact: 'high' | 'medium' | 'low';
    description?: string;
    remediation_plan?: string;
    responsible?: string;
    due_date?: string;
    audit_id?: string | null;
  }) => jsonRequest<VulnerabilityItem>('/api/v1/vulnerabilities', { method: 'POST', body: JSON.stringify(body) }),
  updateVulnerability: (
    vulnId: string,
    body: Partial<{
      status: VulnStatus;
      severity: 'critical' | 'high' | 'medium' | 'low';
      responsible: string;
      remediation_plan: string;
      due_date: string;
    }>
  ) => jsonRequest<VulnerabilityItem>(`/api/v1/vulnerabilities/${vulnId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  proposeVulnerabilityFix: (vulnId: string) =>
    jsonRequest<VulnerabilityItem>(`/api/v1/vulnerabilities/${vulnId}/propose-fix`, { method: 'POST' }),
  deleteVulnerability: (vulnId: string) =>
    jsonRequest<void>(`/api/v1/vulnerabilities/${vulnId}`, { method: 'DELETE' }),
  async downloadVulnerabilitiesMarkdown() {
    const res = await rawRequest('/api/v1/vulnerabilities/export/markdown');
    if (!res.ok) throw new Error('No se pudo exportar el plan de vulnerabilidades.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Urraka_Plan_Vulnerabilidades.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Passive OSINT Public Domain Assistant
  listOsintReports: () => jsonRequest<OsintReport[]>('/api/v1/osint/reports'),
  analyzeOsintDomain: (domain: string, audit_id?: string | null) =>
    jsonRequest<OsintReport>('/api/v1/osint/domain', {
      method: 'POST',
      body: JSON.stringify({ domain, audit_id: audit_id || null }),
    }),
  deleteOsintReport: (reportId: string) =>
    jsonRequest<void>(`/api/v1/osint/reports/${reportId}`, { method: 'DELETE' }),
  async downloadOsintMarkdown(reportId: string, domain: string) {
    const res = await rawRequest(`/api/v1/osint/reports/${reportId}/markdown`);
    if (!res.ok) throw new Error('No se pudo descargar el dossier OSINT.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Urraka_OSINT_${domain}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Platform SuperAdmin (Zero-Access Privacy Wall: ONLY subscriptions & resource usage)
  getPlatformOverview: () => jsonRequest<PlatformAdminOverview>('/api/v1/platform-admin/overview'),
  adminUpdateTenantSubscription: (
    tenantId: string,
    body: {
      plan?: SaaSPlan;
      subscription_status?: 'active' | 'trialing' | 'past_due' | 'canceled';
      is_active?: boolean;
    }
  ) =>
    jsonRequest<{ tenant_id: string; plan: string; subscription_status: string; is_active: boolean; message: string }>(
      `/api/v1/platform-admin/tenants/${tenantId}/subscription`,
      { method: 'PATCH', body: JSON.stringify(body) }
    ),
  adminDeleteTenant: (tenantId: string) =>
    jsonRequest<{ deleted: boolean; tenant_id: string; users_deleted: number; message: string }>(
      `/api/v1/platform-admin/tenants/${tenantId}`,
      { method: 'DELETE' }
    ),

  async scanLocalSecretHygiene(agentUrl: string, scanDir: string, token = ''): Promise<LocalSecretScanResult> {
    const fd = new FormData();
    fd.append('scan_dir', scanDir);
    const headers: Record<string, string> = {};
    if (token) headers['X-Agent-Token'] = token;
    const res = await fetch(`${agentUrl.replace(/\/$/, '')}/defensive/secret-hygiene`, {
      method: 'POST',
      headers,
      body: fd,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || 'Error escaneando carpeta local.');
    }
    return res.json();
  },
};
