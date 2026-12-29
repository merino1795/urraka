import React, { useEffect, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  Database,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api';
import { LicensingPanel } from './LicensingPanel';
import type { PlatformAdminOverview, SaaSPlan } from '../types';

const SUB_BADGE: Record<string, string> = {
  active: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  trialing: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  past_due: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  canceled: 'bg-red-500/20 text-red-300 border-red-500/40',
};

export const PlatformAdminTab: React.FC = () => {
  const [data, setData] = useState<PlatformAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getPlatformOverview();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el panel de SuperAdmin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpdateTenant = async (
    tenantId: string,
    body: { plan?: SaaSPlan; subscription_status?: 'active' | 'trialing' | 'past_due' | 'canceled'; is_active?: boolean }
  ) => {
    setUpdatingId(tenantId);
    setError('');
    setMsg('');
    try {
      const res = await api.adminUpdateTenantSubscription(tenantId, body);
      setMsg(res.message);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error actualizando suscripción');
    } finally {
      setUpdatingId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-cyan-400">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ZERO-ACCESS PRIVACY WALL BANNER */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-violet-950/70 via-slate-900 to-emerald-950/50 border border-violet-500/40 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-violet-400" />
            Consola de Operador / SuperAdmin Urraka (Aislamiento Zero-Access)
          </h2>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar métricas
          </button>
        </div>
        <p className="text-xs text-slate-300 flex items-start gap-2">
          <EyeOff className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {data?.privacy_wall_guarantee ||
              'Aislamiento estricto: esta consola muestra exclusivamente suscripciones, facturación y uso agregado de recursos, sin acceso a auditorías ni evidencias de clientes.'}
          </span>
        </p>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
      )}

      {/* GLOBAL TELEMETRY & BILLING KPIs */}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-cyan-400" />
                Empresas Cliente
              </div>
              <div className="text-2xl font-extrabold text-white mt-1">{data.summary.total_tenants}</div>
              <div className="text-[11px] text-emerald-400 mt-0.5">
                {data.summary.active_paid_subscriptions} suscripción(es) de pago activas
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-emerald-400" />
                MRR Estimado
              </div>
              <div className="text-2xl font-extrabold text-emerald-400 mt-1">
                {data.summary.estimated_mrr_eur} €<span className="text-xs font-normal text-slate-400">/mes</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">Suscripciones SaaS activas</div>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-amber-400" />
                Almacenamiento Total
              </div>
              <div className="text-2xl font-extrabold text-amber-300 mt-1">
                {data.summary.total_storage_mb} <span className="text-xs font-normal text-slate-400">MB</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {data.summary.total_evidences_count} evidencias · {data.summary.total_audits_count} auditorías
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-violet-400" />
                Consumo IA / Masivo
              </div>
              <div className="text-2xl font-extrabold text-violet-300 mt-1">{data.summary.total_ai_calls}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {data.summary.total_massive_analyses} análisis masivos ejecutados
              </div>
            </div>
          </div>

          {/* CLIENT SUBSCRIPTIONS & RESOURCE METERING TABLE (ZERO CLIENT CONTENT) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-bold text-white">
                Suscripciones y Consumo de Recursos por Organización Cliente
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Control comercial y de capacidad: solo muestra plan, estado de pago y cuotas consumidas (nunca el contenido de sus auditorías).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 pr-3">Organización</th>
                    <th className="py-2.5 pr-3">Plan / Precio</th>
                    <th className="py-2.5 pr-3">Suscripción</th>
                    <th className="py-2.5 pr-3">Recursos Consumidos</th>
                    <th className="py-2.5 pr-3">Bóveda</th>
                    <th className="py-2.5">Gestión Operador</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {data.tenants.map((t) => (
                    <tr key={t.tenant_id} className="hover:bg-slate-800/30">
                      <td className="py-3 pr-3">
                        <div className="font-bold text-white">{t.organization_name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{t.slug}</div>
                        <div className="text-[10px] text-slate-500">
                          Facturado: <span className="text-emerald-400 font-semibold">{t.total_billed_eur} €</span>
                        </div>
                      </td>

                      <td className="py-3 pr-3">
                        <div className="font-bold text-cyan-300 uppercase">{t.plan_label}</div>
                        <div className="text-[11px] text-slate-400">{t.monthly_price_eur} € / mes</div>
                      </td>

                      <td className="py-3 pr-3 space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                            SUB_BADGE[t.subscription_status] || SUB_BADGE.active
                          }`}
                        >
                          {t.subscription_status}
                        </span>
                        <div className="text-[10px] text-slate-500 font-mono">
                          Pasarela: {t.billing_provider}
                        </div>
                        {!t.is_active && (
                          <div className="text-[10px] text-red-400 font-bold">SUSPENDIDA</div>
                        )}
                      </td>

                      <td className="py-3 pr-3 font-mono text-[11px] text-slate-300 space-y-0.5">
                        <div>
                          Auditorías: {t.resources.audits_used}/{t.resources.max_audits} · Miembros:{' '}
                          {t.resources.members_used}/{t.resources.max_members}
                        </div>
                        <div>
                          Storage: {t.resources.storage_used_mb}/{t.resources.max_storage_mb} MB ({t.resources.evidences_count} ev.)
                        </div>
                        <div>
                          IA: {t.resources.ai_used_count}/{t.resources.ai_monthly_quota} · Masivos:{' '}
                          {t.resources.massive_analyses_count}
                        </div>
                      </td>

                      <td className="py-3 pr-3">
                        <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-[10px] text-emerald-300">
                          {t.storage_mode}
                        </span>
                      </td>

                      <td className="py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            disabled={updatingId === t.tenant_id}
                            value={t.plan}
                            onChange={(e) => handleUpdateTenant(t.tenant_id, { plan: e.target.value as SaaSPlan })}
                            className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-white"
                          >
                            <option value="free">Free</option>
                            <option value="pro">Pro (49€)</option>
                            <option value="enterprise">Enterprise (199€)</option>
                          </select>
                          <select
                            disabled={updatingId === t.tenant_id}
                            value={t.subscription_status}
                            onChange={(e) =>
                              handleUpdateTenant(t.tenant_id, {
                                subscription_status: e.target.value as 'active' | 'trialing' | 'past_due' | 'canceled',
                              })
                            }
                            className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-[11px] text-white"
                          >
                            <option value="active">active</option>
                            <option value="trialing">trialing</option>
                            <option value="past_due">past_due</option>
                            <option value="canceled">canceled</option>
                          </select>
                          <button
                            type="button"
                            disabled={updatingId === t.tenant_id}
                            onClick={() => handleUpdateTenant(t.tenant_id, { is_active: !t.is_active })}
                            className={`px-2 py-1 rounded text-[11px] font-semibold ${
                              t.is_active
                                ? 'bg-red-500/15 hover:bg-red-500/25 text-red-300'
                                : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                            }`}
                          >
                            {t.is_active ? 'Suspender' : 'Reactivar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* VENDOR ED25519 SELF-HOSTED LICENSING PANEL (STRICTLY FOR PLATFORM SUPERADMIN) */}
      <LicensingPanel isAdmin={true} />
    </div>
  );
};
