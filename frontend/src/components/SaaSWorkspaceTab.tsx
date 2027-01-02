import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building2,
  Check,
  CreditCard,
  Download,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Lock,
  Pencil,
  Receipt,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { LicensingPanel } from './LicensingPanel';
import type {
  AuditLogEntry,
  BillingOverview,
  CheckoutStartResponse,
  LicenseStatus,
  MemberRole,
  PrivacySummary,
  StorageMode,
  StorageTestResponse,
  Tenant,
  TenantStorageConfig,
  User,
} from '../types';

interface Props {
  user: User;
  tenant: Tenant | null;
  storageConfig: TenantStorageConfig | null;
  onTenantUpdated: (t: Tenant) => void;
  onStorageUpdated: (cfg: TenantStorageConfig) => void;
  onAccountErased: () => void;
}

const ROLE_DISPLAY: Record<string, string> = {
  owner: 'Responsable Empresa',
  admin: 'Admin Empresa',
  dpo: 'DPO / Privacidad',
  auditor: 'Auditor',
  viewer: 'Solo Lectura',
};

export const SaaSWorkspaceTab: React.FC<Props> = ({
  user,
  tenant,
  storageConfig,
  onTenantUpdated,
  onStorageUpdated,
  onAccountErased,
}) => {
  const [members, setMembers] = useState<User[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [privacy, setPrivacy] = useState<PrivacySummary | null>(null);
  const [billing, setBilling] = useState<BillingOverview | null>(null);
  const [licStatus, setLicStatus] = useState<LicenseStatus | null>(null);

  // Payment Gateway Checkout state
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [sandboxModal, setSandboxModal] = useState<CheckoutStartResponse | null>(null);

  // New member form
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<MemberRole>('auditor');
  const [password, setPassword] = useState('');

  // Edit member modal (owner/admin editing employee name, role, status or password)
  const [editingMember, setEditingMember] = useState<User | null>(null);
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberRole, setEditMemberRole] = useState<MemberRole>('auditor');
  const [editMemberActive, setEditMemberActive] = useState(true);
  const [editMemberPassword, setEditMemberPassword] = useState('');
  const [editMemberBusy, setEditMemberBusy] = useState(false);

  // Storage sovereignty form
  const [stMode, setStMode] = useState<StorageMode>(storageConfig?.mode || 'saas_cloud');
  const [agentUrl, setAgentUrl] = useState(storageConfig?.local_agent_url || 'http://127.0.0.1:8787');
  const [agentToken, setAgentToken] = useState('');
  const [s3Endpoint, setS3Endpoint] = useState(storageConfig?.s3_endpoint_url || '');
  const [s3Bucket, setS3Bucket] = useState(storageConfig?.s3_bucket_name || '');
  const [s3Region, setS3Region] = useState(storageConfig?.s3_region || 'auto');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [storageTest, setStorageTest] = useState<StorageTestResponse | null>(null);

  // Retention days (RGPD Art. 5.1.e)
  const [retentionDays, setRetentionDays] = useState(365);

  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const isCompanyManager = user.role === 'owner' || user.role === 'admin';
  const isPrivacyOfficer = isCompanyManager || user.role === 'dpo';

  const load = async () => {
    try {
      const [m, l, p, b, ls] = await Promise.all([
        api.listMembers(),
        api.listAuditLogs(),
        api.getPrivacySummary(),
        api.getBillingOverview(),
        api.getLicenseStatus(false),
      ]);
      setMembers(m);
      setLogs(l);
      setPrivacy(p);
      setBilling(b);
      setLicStatus(ls);
      setRetentionDays(p.retention_days);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (storageConfig) {
      setStMode(storageConfig.mode);
      if (storageConfig.local_agent_url) setAgentUrl(storageConfig.local_agent_url);
      setS3Endpoint(storageConfig.s3_endpoint_url);
      setS3Bucket(storageConfig.s3_bucket_name);
      setS3Region(storageConfig.s3_region || 'auto');
    }
  }, [storageConfig]);

  const handleStartCheckout = async (plan: 'pro' | 'enterprise') => {
    setCheckoutBusy(true);
    setError('');
    setMsg('');
    try {
      const session = await api.startCheckout(plan);
      if (session.mode === 'stripe' && session.checkout_url) {
        window.location.href = session.checkout_url;
      } else {
        setSandboxModal(session);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error iniciando pasarela de pago');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleConfirmSandboxPayment = async () => {
    if (!sandboxModal) return;
    setCheckoutBusy(true);
    setError('');
    try {
      const res = await api.confirmSandboxCheckout(sandboxModal.plan, sandboxModal.session_id);
      onTenantUpdated(res.tenant);
      setSandboxModal(null);
      setMsg(`¡Suscripción activada! Factura emitida: ${res.invoice_number}. Nuevas cuotas disponibles al instante.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error confirmando pago');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (!window.confirm('¿Cancelar la suscripción de pago y volver al plan Starter Free?')) return;
    setCheckoutBusy(true);
    setError('');
    try {
      const res = await api.cancelSubscription();
      onTenantUpdated(res.tenant);
      setMsg('Suscripción cancelada. Tu organización ha vuelto al plan Starter Free.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cancelando suscripción');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      await api.addMember({ email, full_name: fullName, role, password });
      setEmail('');
      setFullName('');
      setPassword('');
      setMsg('Miembro añadido correctamente a tu organización.');
      const freshTenant = await api.getTenant();
      onTenantUpdated(freshTenant);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error añadiendo miembro');
    }
  };

  const openEditMember = (m: User) => {
    setEditingMember(m);
    setEditMemberName(m.full_name);
    setEditMemberRole((m.role === 'owner' ? 'admin' : m.role) as MemberRole);
    setEditMemberActive(m.is_active);
    setEditMemberPassword('');
    setError('');
  };

  const handleDeleteMember = async (m: User) => {
    const ok = window.confirm(
      `¿Eliminar definitivamente la cuenta de ${m.full_name} (${m.email}) de tu organización?\n\n` +
        'Esta acción no se puede deshacer y sus registros quedarán anonimizados.'
    );
    if (!ok) return;
    setError('');
    setMsg('');
    try {
      const res = await api.deleteMember(m.id);
      setMsg(res.message);
      const updatedTenant = await api.getTenant();
      onTenantUpdated(updatedTenant);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el miembro.');
    }
  };

  const handleSaveMemberEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setEditMemberBusy(true);
    setError('');
    setMsg('');
    try {
      const payload: {
        full_name?: string;
        role?: MemberRole;
        is_active?: boolean;
        new_password?: string;
      } = {};
      if (editMemberName.trim() !== editingMember.full_name) {
        payload.full_name = editMemberName.trim();
      }
      if (editingMember.role !== 'owner') {
        if (editMemberRole !== editingMember.role) payload.role = editMemberRole;
        if (editMemberActive !== editingMember.is_active) payload.is_active = editMemberActive;
      }
      if (editMemberPassword.trim()) {
        payload.new_password = editMemberPassword;
      }
      await api.updateMember(editingMember.id, payload);
      setEditingMember(null);
      setEditMemberPassword('');
      setMsg(
        payload.new_password
          ? `Datos y contraseña de ${editingMember.email} actualizados correctamente.`
          : `Datos de ${editingMember.email} actualizados correctamente.`
      );
      const freshTenant = await api.getTenant();
      onTenantUpdated(freshTenant);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error actualizando miembro');
    } finally {
      setEditMemberBusy(false);
    }
  };

  const buildStoragePayload = () => ({
    mode: stMode,
    local_agent_url: stMode === 'local_agent' ? agentUrl : '',
    local_agent_token: agentToken || undefined,
    s3_endpoint_url: stMode === 'byos_s3' ? s3Endpoint : '',
    s3_bucket_name: stMode === 'byos_s3' ? s3Bucket : '',
    s3_region: s3Region || 'auto',
    s3_access_key: s3AccessKey || undefined,
    s3_secret_key: s3SecretKey || undefined,
    prompt_on_login: stMode === 'local_agent',
  });

  const handleTestStorage = async () => {
    setError('');
    setStorageTest(null);
    try {
      const res = await api.testStorageConnection(buildStoragePayload());
      setStorageTest(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error probando almacenamiento');
    }
  };

  const handleSaveStorage = async () => {
    setError('');
    setMsg('');
    try {
      const saved = await api.saveStorageConfig(buildStoragePayload());
      onStorageUpdated(saved);
      setAgentToken('');
      setS3AccessKey('');
      setS3SecretKey('');
      setMsg(`Soberanía de almacenamiento actualizada a «${saved.mode}».`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando almacenamiento');
    }
  };

  const handleUpdateRetention = async () => {
    setError('');
    setMsg('');
    try {
      await api.updateRetention(retentionDays);
      setMsg(`Plazo de conservación RGPD actualizado a ${retentionDays} días.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error actualizando retención');
    }
  };

  const handleExportRGPD = async () => {
    try {
      const data = await api.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Urraka_RGPD_Export_${user.email}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('Exportación portátil de datos personales (Art. 15 y 20 RGPD) descargada.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error exportando datos RGPD');
    }
  };

  const handleDeleteAccountRGPD = async () => {
    if (
      !window.confirm(
        '¿Seguro que deseas ejercer el Derecho al Olvido (Art. 17 RGPD)? Se eliminará tu cuenta, tus API keys cifradas y se anonimizarán tus registros.'
      )
    ) {
      return;
    }
    try {
      await api.deleteMyAccount();
      onAccountErased();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar cuenta');
    }
  };

  const pct = (used: number, max: number) => Math.min(100, Math.round((used / Math.max(1, max)) * 100));

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs animate-reveal-fade">
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 border-l-2 border-l-red-400 text-red-200 text-xs animate-reveal-fade">
          {error}
        </div>
      )}

      {/* SUBSCRIPTION, QUOTAS & PAYMENT GATEWAY */}
      {tenant && (
        <div className="panel rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-accent" />
                Suscripción, Cuotas y Facturación · {tenant.name}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Gestiona tu plan de empresa y tus pagos seguros. {billing?.gateway_notice}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-accent/10 border border-accent/30 text-accent font-mono text-[11px] font-semibold uppercase">
                Plan {tenant.plan_label}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-mono uppercase">
                {tenant.subscription_status || 'active'}
              </span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Auditorías', used: tenant.usage.audits_used, max: tenant.max_audits, unit: '' },
              { label: 'Evidencias Cloud', used: tenant.usage.storage_used_mb, max: tenant.max_storage_mb, unit: ' MB' },
              { label: 'Miembros equipo', used: tenant.usage.members_used, max: tenant.max_members, unit: '' },
              { label: 'Cuota IA mensual', used: tenant.usage.ai_used_count, max: tenant.ai_monthly_quota, unit: '' },
            ].map((q) => (
              <div key={q.label} className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">{q.label}</span>
                  <span className="font-mono text-white font-semibold tabular-nums">
                    {q.used}
                    {q.unit} / {q.max}
                    {q.unit}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-accent rounded-full transition-all duration-700 ease-spring"
                    style={{ width: `${pct(q.used, q.max)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {billing && (
            <div className="grid md:grid-cols-3 gap-4 pt-1">
              {billing.plans.map((p) => {
                const active = tenant.plan === p.id;
                return (
                  <div
                    key={p.id}
                    className={`interactive-card p-5 rounded-xl border flex flex-col justify-between gap-4 ${
                      active ? 'bg-accent/[0.06] border-accent/45' : 'bg-canvas/85 border-line-subtle'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-bold text-white">{p.label}</span>
                        <span className="font-mono text-sm font-bold text-accent tabular-nums">
                          {p.price_eur === 0 ? 'Gratis' : `${p.price_eur} € / mes`}
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-xs text-slate-300">
                        {p.features.map((f) => (
                          <li key={f} className="flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isCompanyManager && (
                      <div>
                        {active ? (
                          <div className="space-y-2">
                            <div className="w-full py-2 rounded-xl bg-surface-2 border border-line-subtle text-slate-300 text-center text-xs font-semibold">
                              Plan actual
                            </div>
                            {p.id !== 'free' && (
                              <button
                                type="button"
                                disabled={checkoutBusy}
                                onClick={handleCancelSubscription}
                                className="w-full py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-medium"
                              >
                                Cancelar suscripción y volver a Free
                              </button>
                            )}
                          </div>
                        ) : p.id === 'free' ? (
                          <button
                            type="button"
                            disabled={checkoutBusy}
                            onClick={handleCancelSubscription}
                            className="btn-secondary w-full py-2 rounded-xl text-xs font-semibold"
                          >
                            Cambiar a Starter Free
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={checkoutBusy}
                            onClick={() => handleStartCheckout(p.id as 'pro' | 'enterprise')}
                            className="btn-primary w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            {billing.gateway_mode === 'stripe'
                              ? `Contratar con Stripe (${p.price_eur} €/mes)`
                              : `Pasarela de Pago (${p.price_eur} €/mes)`}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Billing Invoices History */}
          {billing && billing.invoices.length > 0 && (
            <div className="pt-4 border-t border-line-subtle space-y-2.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-emerald-400" />
                Historial de Facturas ({billing.invoices.length})
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {billing.invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3 rounded-xl bg-canvas border border-line-subtle flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-mono font-semibold text-white">{inv.invoice_number}</div>
                      <div className="text-[10px] font-mono text-slate-500 uppercase">
                        Plan {inv.plan} · {inv.provider}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-mono font-bold text-emerald-400">
                        {inv.amount_eur} {inv.currency}
                      </div>
                      <div className="text-[10px] text-slate-500">{new Date(inv.created_at).toLocaleDateString()}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* DATA SOVEREIGNTY / ZERO-LEAKAGE STORAGE PANEL */}
      <div className="panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-emerald-400" />
              Soberanía de Datos y Almacenamiento Privado (Zero-Leakage)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Elige dónde se guardan los archivos de tu organización para evitar fugas de datos hacia la nube.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-mono">
            Modo: {storageConfig?.mode || 'saas_cloud'}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { id: 'local_agent' as const, title: 'Agente Local (PC/Servidor)', sub: 'Archivos y escaneo +55k págs en tu equipo' },
            { id: 'browser_local' as const, title: 'Navegador Local (Zero-Cloud)', sub: '0 bytes subidos · Solo hash SHA-256' },
            { id: 'byos_s3' as const, title: 'Servidor Propio S3 / MinIO', sub: 'Bucket propio con claves cifradas' },
            { id: 'saas_cloud' as const, title: 'SaaS Cloud Gestionado', sub: 'Neon / Cloud · Ideal para demos y móvil' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={!isCompanyManager}
              onClick={() => {
                setStMode(opt.id);
                setStorageTest(null);
              }}
              className={`btn-tactile p-3.5 rounded-xl border text-left transition-colors ${
                stMode === opt.id
                  ? 'bg-emerald-500/10 border-emerald-500/45 text-white'
                  : 'bg-canvas border-line-subtle text-slate-400 hover:border-line hover:text-slate-200'
              }`}
            >
              <div className="text-xs font-semibold">{opt.title}</div>
              <div className="text-[11px] opacity-80 mt-0.5 leading-relaxed">{opt.sub}</div>
            </button>
          ))}
        </div>

        {stMode === 'local_agent' && (
          <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/25 border-l-2 border-l-amber-400 text-amber-200/90 text-xs space-y-3">
            <div className="flex items-center gap-2 font-semibold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Almacenamiento Soberano en tu PC o Servidor (IP dinámica)
            </div>
            <p className="leading-relaxed">
              Tus evidencias y volcados confidenciales <strong>nunca suben a la nube del SaaS</strong>; se guardan y escanean
              en tu <code className="font-mono">local-agent</code>. Recuerda que los archivos solo estarán disponibles mientras tu equipo/agente esté encendido.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                disabled={!isCompanyManager}
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                placeholder="http://127.0.0.1:8787 o https://tu-tunel.trycloudflare.com"
                className="field-input px-3 py-2 rounded-xl text-xs font-mono"
              />
              <input
                type="password"
                disabled={!isCompanyManager}
                value={agentToken}
                onChange={(e) => setAgentToken(e.target.value)}
                placeholder={
                  storageConfig?.has_local_agent_token
                    ? `Token guardado (${storageConfig.local_agent_token_hint})`
                    : 'Token opcional X-Agent-Token'
                }
                className="field-input px-3 py-2 rounded-xl text-xs"
              />
            </div>
          </div>
        )}

        {stMode === 'byos_s3' && (
          <div className="grid sm:grid-cols-2 gap-3 p-4 rounded-xl bg-canvas border border-line-subtle">
            <input
              disabled={!isCompanyManager}
              value={s3Endpoint}
              onChange={(e) => setS3Endpoint(e.target.value)}
              placeholder="Endpoint HTTPS (ej. https://minio.miempresa.es)"
              className="field-input px-3 py-2 rounded-xl text-xs font-mono"
            />
            <input
              disabled={!isCompanyManager}
              value={s3Bucket}
              onChange={(e) => setS3Bucket(e.target.value)}
              placeholder="Nombre del bucket (ej. auditorias-privadas)"
              className="field-input px-3 py-2 rounded-xl text-xs"
            />
            <input
              type="password"
              disabled={!isCompanyManager}
              value={s3AccessKey}
              onChange={(e) => setS3AccessKey(e.target.value)}
              placeholder={storageConfig?.has_s3_credentials ? `Access Key cifrada (${storageConfig.s3_key_hint})` : 'S3 Access Key'}
              className="field-input px-3 py-2 rounded-xl text-xs"
            />
            <input
              type="password"
              disabled={!isCompanyManager}
              value={s3SecretKey}
              onChange={(e) => setS3SecretKey(e.target.value)}
              placeholder="S3 Secret Key (se cifra con Fernet)"
              className="field-input px-3 py-2 rounded-xl text-xs"
            />
          </div>
        )}

        {storageTest && (
          <div
            className={`p-3 rounded-xl border text-xs animate-reveal-fade ${
              storageTest.reachable
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-red-500/10 border-red-500/30 text-red-200'
            }`}
          >
            {storageTest.message} ({storageTest.latency_ms} ms)
          </div>
        )}

        {isCompanyManager && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleTestStorage}
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probar conexión
            </button>
            <button
              type="button"
              onClick={handleSaveStorage}
              className="btn-primary px-4 py-2 rounded-xl text-xs font-semibold"
            >
              Guardar política de almacenamiento
            </button>
          </div>
        )}
      </div>

      {/* SELF-HOSTED ACTIVATION PANEL */}
      {licStatus?.deployment_mode === 'self_hosted' && <LicensingPanel isAdmin={isCompanyManager} />}

      {/* RGPD / LOPDGDD PRIVACY & ARCO-POL PANEL */}
      {privacy && (
        <div className="panel rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-accent" />
                Protección de Datos y Derechos RGPD (ARCO-POL)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cumplimiento Art. 15, 16, 17, 20 y 25 del RGPD / LOPDGDD integrado directamente en tu cuenta.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportRGPD}
                className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-accent text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar mis datos (Art. 15/20)
              </button>
              <button
                type="button"
                onClick={handleDeleteAccountRGPD}
                className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Derecho al Olvido (Art. 17)
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-2">
              <div className="font-semibold text-slate-200">Derechos activos y consentimientos verificables</div>
              <ul className="space-y-1 text-slate-400">
                {privacy.rgpd_rights.map((r) => (
                  <li key={r} className="flex items-start gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-3">
              <div className="font-semibold text-slate-200">Plazo de conservación (Art. 5.1.e RGPD)</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={30}
                  max={3650}
                  disabled={!isPrivacyOfficer}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="field-input w-28 px-3 py-1.5 rounded-xl text-xs font-mono"
                />
                <span className="text-slate-400">días</span>
                {isPrivacyOfficer && (
                  <button
                    type="button"
                    onClick={handleUpdateRetention}
                    className="btn-secondary px-3 py-1.5 rounded-xl text-accent text-xs font-medium"
                  >
                    Aplicar retención
                  </button>
                )}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Consentimientos: {privacy.consents.length} · Política vigente: v2.0-2026
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TEAM MEMBERS & AUDIT TRAIL */}
      <div className="grid lg:grid-cols-2 gap-5">
        <div className="panel rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-accent" />
            Miembros de mi Empresa ({members.length})
          </h3>

          <div className="space-y-2">
            {members.map((m) => {
              const initials = m.full_name
                .split(' ')
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0].toUpperCase())
                .join('');
              const canEdit = isCompanyManager && (m.role !== 'owner' || user.role === 'owner');
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl bg-canvas border border-line-subtle text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {m.avatar_data ? (
                      <img
                        src={m.avatar_data}
                        alt={m.full_name}
                        className="w-8 h-8 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center font-mono text-[11px] font-bold text-slate-300 shrink-0">
                        {initials || 'U'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-white truncate">{m.full_name}</span>
                        {!m.is_active && (
                          <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 font-mono text-[9px] uppercase">
                            Inactivo
                          </span>
                        )}
                      </div>
                      <div className="text-slate-400 truncate">{m.email}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2.5 py-1 rounded-md bg-surface-2 border border-line-subtle text-slate-200 font-mono text-[10px]">
                      {ROLE_DISPLAY[m.role] || m.role}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditMember(m)}
                        title="Editar nombre, rol o contraseña de este miembro"
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] text-slate-200"
                      >
                        <Pencil className="w-3 h-3 text-accent" />
                        Editar
                      </button>
                    )}
                    {isCompanyManager && m.role !== 'owner' && m.id !== user.id && (
                      <button
                        type="button"
                        onClick={() => handleDeleteMember(m)}
                        title="Eliminar esta cuenta de la organización"
                        className="btn-tactile inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-[11px]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isCompanyManager && (
            <form onSubmit={handleAddMember} className="pt-3 border-t border-line-subtle space-y-3">
              <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <UserPlus className="w-4 h-4 text-emerald-400" />
                Invitar miembro al equipo (RBAC)
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Nombre completo"
                  className="field-input px-3 py-2 rounded-xl text-xs"
                />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@organizacion.es"
                  className="field-input px-3 py-2 rounded-xl text-xs"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as MemberRole)}
                  className="field-input px-3 py-2 rounded-xl text-xs"
                >
                  <option value="auditor">Auditor (leer y editar)</option>
                  <option value="dpo">DPO (Delegado Protección Datos)</option>
                  <option value="viewer">Solo lectura (Viewer)</option>
                  <option value="admin">Admin de Empresa</option>
                </select>
                <input
                  required
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Contraseña inicial segura"
                  className="field-input px-3 py-2 rounded-xl text-xs"
                />
              </div>
              <button type="submit" className="btn-primary px-4 py-2 rounded-xl text-xs font-semibold">
                Añadir miembro
              </button>
            </form>
          )}
        </div>

        <div className="panel rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-amber-400" />
            Registro de Actividad (Audit Trail)
          </h3>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div key={log.id} className="p-2.5 rounded-xl bg-canvas border border-line-subtle text-[11px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-accent flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    {log.action}
                  </span>
                  <span className="text-slate-500 font-mono tabular-nums">
                    {new Date(log.created_at).toLocaleString()} · {log.ip_address}
                  </span>
                </div>
                <div className="text-slate-300">{log.details}</div>
                <div className="text-slate-500">{log.user_email}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* EDIT TEAM MEMBER MODAL (OWNER / ADMIN) */}
      {editingMember &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEditingMember(null);
            }}
          >
          <form
            onSubmit={handleSaveMemberEdit}
            className="panel-elevated rounded-2xl max-w-md w-full overflow-hidden animate-modal-in"
          >
            <div className="px-6 py-4 border-b border-line-subtle flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-white truncate">
                  Editar miembro del equipo
                </h3>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">{editingMember.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1.5">Nombre completo</label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={editMemberName}
                  onChange={(e) => setEditMemberName(e.target.value)}
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
              </div>

              {editingMember.role !== 'owner' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Rol en la empresa</label>
                    <select
                      value={editMemberRole}
                      onChange={(e) => setEditMemberRole(e.target.value as MemberRole)}
                      className="field-input w-full px-3 py-2 rounded-xl"
                    >
                      <option value="auditor">Auditor</option>
                      <option value="dpo">DPO</option>
                      <option value="viewer">Solo lectura</option>
                      <option value="admin">Admin Empresa</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">Estado de acceso</label>
                    <select
                      value={editMemberActive ? 'active' : 'inactive'}
                      onChange={(e) => setEditMemberActive(e.target.value === 'active')}
                      className="field-input w-full px-3 py-2 rounded-xl"
                    >
                      <option value="active">Activo</option>
                      <option value="inactive">Suspendido</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-line-subtle space-y-1.5">
                <label className="flex items-center gap-1.5 text-slate-300 font-medium">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
                  Restablecer contraseña (opcional)
                </label>
                <input
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  value={editMemberPassword}
                  onChange={(e) => setEditMemberPassword(e.target.value)}
                  placeholder="Dejar vacío para mantener la contraseña actual"
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
                <p className="text-[11px] text-slate-500">
                  Mínimo 10 caracteres con mayúsculas, minúsculas, número y símbolo.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-line-subtle bg-canvas/60 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editMemberBusy}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
              >
                {editMemberBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Guardar cambios
              </button>
            </div>
          </form>
        </div>,
          document.body
        )}

      {/* SANDBOX PAYMENT CHECKOUT MODAL */}
      {sandboxModal &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSandboxModal(null);
            }}
          >
          <div className="panel-elevated rounded-2xl max-w-md w-full overflow-hidden animate-modal-in">
            <div className="px-6 py-4 border-b border-line-subtle flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-accent" />
                Pasarela de Pago · Sandbox
              </h3>
              <button
                type="button"
                onClick={() => setSandboxModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/25 text-amber-200/90 text-xs">
                <strong>Entorno de demostración sin cargo real:</strong> al configurar{' '}
                <code className="font-mono">STRIPE_SECRET_KEY</code> y <code className="font-mono">STRIPE_PRICE_*</code>, este botón redirigirá
                a <strong>Stripe Checkout</strong> (PCI-DSS).
              </div>

              <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Plan seleccionado</span>
                  <span className="font-semibold text-white">{sandboxModal.plan_label || sandboxModal.plan.toUpperCase()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Base imponible mensual</span>
                  <span className="font-mono text-slate-200 tabular-nums">{sandboxModal.amount_eur} €</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">IVA (21%)</span>
                  <span className="font-mono text-slate-200 tabular-nums">{sandboxModal.vat_eur} €</span>
                </div>
                <div className="flex justify-between border-t border-line-subtle pt-2 text-sm">
                  <span className="font-semibold text-white">Total simulado / mes</span>
                  <span className="font-mono font-bold text-emerald-400 tabular-nums">{sandboxModal.total_eur} €</span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-line-subtle bg-canvas/60 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSandboxModal(null)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={handleConfirmSandboxPayment}
                className="btn-accent inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold"
              >
                {checkoutBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Building2 className="w-3.5 h-3.5" />}
                Simular pago y activar
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
