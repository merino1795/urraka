import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CreditCard,
  Download,
  HardDrive,
  History,
  Loader2,
  Lock,
  Receipt,
  RefreshCw,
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
      {msg && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs">{msg}</div>}
      {error && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>}

      {/* SUBSCRIPTION, QUOTAS & PAYMENT GATEWAY (STRIPE / SANDBOX) */}
      {tenant && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-cyan-400" />
                Mi Suscripción, Cuotas y Pasarela de Pago · {tenant.name}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Gestiona tu plan de empresa y tus pagos seguros. {billing?.gateway_notice}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-xs font-bold uppercase">
                Plan {tenant.plan_label}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-mono uppercase">
                {tenant.subscription_status || 'active'}
              </span>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Auditorías', used: tenant.usage.audits_used, max: tenant.max_audits, unit: '' },
              { label: 'Evidencias Cloud', used: tenant.usage.storage_used_mb, max: tenant.max_storage_mb, unit: ' MB' },
              { label: 'Miembros equipo', used: tenant.usage.members_used, max: tenant.max_members, unit: '' },
              { label: 'Cuota IA mensual', used: tenant.usage.ai_used_count, max: tenant.ai_monthly_quota, unit: '' },
            ].map((q) => (
              <div key={q.label} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">{q.label}</span>
                  <span className="font-mono text-white font-semibold">
                    {q.used}
                    {q.unit} / {q.max}
                    {q.unit}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${pct(q.used, q.max)}%` }} />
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
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-4 ${
                      active ? 'bg-cyan-500/10 border-cyan-400' : 'bg-slate-950/70 border-slate-800'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white">{p.label}</span>
                        <span className="text-sm font-extrabold text-cyan-300">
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
                            <div className="w-full py-2 rounded-lg bg-slate-800 text-slate-300 text-center text-xs font-bold">
                              Plan actual
                            </div>
                            {p.id !== 'free' && (
                              <button
                                type="button"
                                disabled={checkoutBusy}
                                onClick={handleCancelSubscription}
                                className="w-full py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[11px] font-semibold"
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
                            className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                          >
                            Cambiar a Starter Free
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={checkoutBusy}
                            onClick={() => handleStartCheckout(p.id as 'pro' | 'enterprise')}
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold transition"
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
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-emerald-400" />
                Historial de Facturas y Recibos ({billing.invoices.length})
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {billing.invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-white">{inv.invoice_number}</div>
                      <div className="text-[11px] text-slate-400 uppercase">
                        Plan {inv.plan} · {inv.provider}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-emerald-400">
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
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <HardDrive className="w-5 h-5 text-emerald-400" />
              Soberanía de Datos y Almacenamiento Privado (Zero-Leakage)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Elige dónde se guardan los archivos de tu organización para evitar fugas de datos hacia la nube.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono">
            Modo activo: {storageConfig?.mode || 'saas_cloud'}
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
              className={`p-3.5 rounded-xl border text-left transition ${
                stMode === opt.id
                  ? 'bg-emerald-500/15 border-emerald-400 text-white'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
              }`}
            >
              <div className="text-xs font-bold">{opt.title}</div>
              <div className="text-[11px] opacity-80 mt-0.5">{opt.sub}</div>
            </button>
          ))}
        </div>

        {stMode === 'local_agent' && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs space-y-3">
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Almacenamiento Soberano en tu PC o Servidor (IP dinámica)
            </div>
            <p>
              Tus evidencias y volcados confidenciales <strong>nunca suben a la nube del SaaS</strong>; se guardan y escanean
              en tu <code>local-agent</code>. Recuerda que los archivos solo estarán disponibles mientras tu equipo/agente esté encendido.
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                disabled={!isCompanyManager}
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                placeholder="http://127.0.0.1:8787 o https://tu-tunel.trycloudflare.com"
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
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
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>
          </div>
        )}

        {stMode === 'byos_s3' && (
          <div className="grid sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-950/70 border border-slate-800">
            <input
              disabled={!isCompanyManager}
              value={s3Endpoint}
              onChange={(e) => setS3Endpoint(e.target.value)}
              placeholder="Endpoint HTTPS (ej. https://minio.miempresa.es)"
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
            />
            <input
              disabled={!isCompanyManager}
              value={s3Bucket}
              onChange={(e) => setS3Bucket(e.target.value)}
              placeholder="Nombre del bucket (ej. auditorias-privadas)"
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <input
              type="password"
              disabled={!isCompanyManager}
              value={s3AccessKey}
              onChange={(e) => setS3AccessKey(e.target.value)}
              placeholder={storageConfig?.has_s3_credentials ? `Access Key cifrada (${storageConfig.s3_key_hint})` : 'S3 Access Key'}
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <input
              type="password"
              disabled={!isCompanyManager}
              value={s3SecretKey}
              onChange={(e) => setS3SecretKey(e.target.value)}
              placeholder="S3 Secret Key (se cifra con Fernet)"
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
          </div>
        )}

        {storageTest && (
          <div
            className={`p-3 rounded-lg border text-xs ${
              storageTest.reachable
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                : 'bg-red-500/10 border-red-500/40 text-red-200'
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-700 hover:border-cyan-400 text-xs font-semibold text-slate-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Probar conexión
            </button>
            <button
              type="button"
              onClick={handleSaveStorage}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
            >
              Guardar política de almacenamiento
            </button>
          </div>
        )}
      </div>

      {/* SELF-HOSTED ACTIVATION PANEL — ONLY SHOWN IF DEPLOYED ON CLIENT'S OWN SELF-HOSTED SERVER */}
      {licStatus?.deployment_mode === 'self_hosted' && <LicensingPanel isAdmin={isCompanyManager} />}

      {/* RGPD / LOPDGDD PRIVACY & ARCO-POL PANEL */}
      {privacy && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Lock className="w-5 h-5 text-cyan-400" />
                Protección de Datos Personales y Derechos RGPD (ARCO-POL)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Cumplimiento Art. 15, 16, 17, 20 y 25 del RGPD / LOPDGDD integrado directamente en tu cuenta.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportRGPD}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar mis datos (Art. 15/20)
              </button>
              <button
                type="button"
                onClick={handleDeleteAccountRGPD}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Derecho al Olvido (Art. 17)
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="font-bold text-slate-200">Derechos activos y consentimientos verificables</div>
              <ul className="space-y-1 text-slate-400">
                {privacy.rgpd_rights.map((r) => (
                  <li key={r} className="flex items-start gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="font-bold text-slate-200">Plazo de conservación de tu empresa (Art. 5.1.e RGPD)</div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={30}
                  max={3650}
                  disabled={!isPrivacyOfficer}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value))}
                  className="w-28 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                />
                <span className="text-slate-400">días</span>
                {isPrivacyOfficer && (
                  <button
                    type="button"
                    onClick={handleUpdateRetention}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold"
                  >
                    Aplicar retención
                  </button>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Consentimientos registrados: {privacy.consents.length} · Política vigente: v2.0-2026
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TEAM MEMBERS & AUDIT TRAIL */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400" />
            Miembros de mi Empresa ({members.length})
          </h3>

          <div className="space-y-2">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"
              >
                <div>
                  <div className="font-semibold text-white">{m.full_name}</div>
                  <div className="text-slate-400">{m.email}</div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-800 text-cyan-300 font-semibold text-[10px]">
                  {ROLE_DISPLAY[m.role] || m.role}
                </span>
              </div>
            ))}
          </div>

          {isCompanyManager && (
            <form onSubmit={handleAddMember} className="pt-3 border-t border-slate-800 space-y-3">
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
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="correo@organizacion.es"
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as MemberRole)}
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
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
                  className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
              >
                Añadir miembro
              </button>
            </form>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-amber-400" />
            Registro de Actividad de mi Empresa (Audit Trail)
          </h3>
          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div key={log.id} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800/80 text-[11px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-cyan-300 flex items-center gap-1">
                    <Shield className="w-3 h-3" />
                    {log.action}
                  </span>
                  <span className="text-slate-500 font-mono">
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

      {/* SANDBOX PAYMENT CHECKOUT MODAL (WHEN STRIPE LIVE KEYS AREN'T CONFIGURED) */}
      {sandboxModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-cyan-500/40 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-cyan-400" />
                Pasarela de Pago · Modo Sandbox
              </h3>
              <button
                type="button"
                onClick={() => setSandboxModal(null)}
                className="p-1 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <strong>Entorno de demostración sin cargo real:</strong> cuando configures{' '}
              <code>STRIPE_SECRET_KEY</code> y <code>STRIPE_PRICE_*</code> en Render, este botón redirigirá
              automáticamente a <strong>Stripe Checkout</strong> (PCI-DSS).
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Plan seleccionado</span>
                <span className="font-bold text-white">{sandboxModal.plan_label || sandboxModal.plan.toUpperCase()}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Base imponible mensual</span>
                <span className="font-mono text-slate-200">{sandboxModal.amount_eur} €</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">IVA (21%)</span>
                <span className="font-mono text-slate-200">{sandboxModal.vat_eur} €</span>
              </div>
              <div className="flex justify-between border-t border-slate-800 pt-2 text-sm">
                <span className="font-bold text-white">Total simulado / mes</span>
                <span className="font-extrabold text-emerald-400">{sandboxModal.total_eur} €</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSandboxModal(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={handleConfirmSandboxPayment}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
              >
                {checkoutBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Building2 className="w-4 h-4" />}
                Simular pago y activar suscripción
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
