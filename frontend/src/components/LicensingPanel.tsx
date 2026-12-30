import React, { useEffect, useState } from 'react';
import { Ban, Check, Copy, KeyRound, RefreshCw, Server } from 'lucide-react';
import { api } from '../api';
import type { IssuedLicense, LicenseStatus } from '../types';

interface Props {
  isAdmin: boolean;
}

export const LicensingPanel: React.FC<Props> = ({ isAdmin }) => {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [issued, setIssued] = useState<IssuedLicense[]>([]);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [plan, setPlan] = useState<'trial' | 'pro' | 'enterprise'>('pro');
  const [durationDays, setDurationDays] = useState(365);
  const [maxUsers, setMaxUsers] = useState(25);
  const [activateToken, setActivateToken] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async (checkRemote = false) => {
    try {
      const st = await api.getLicenseStatus(checkRemote);
      setStatus(st);
      if (isAdmin && st.deployment_mode === 'saas_demo') {
        const list = await api.listIssuedLicenses();
        setIssued(list);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load(false);
  }, [isAdmin]);

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const rec = await api.issueLicense({
        customer_name: customerName,
        customer_email: customerEmail,
        plan,
        duration_days: durationDays,
        max_users: maxUsers,
        max_audits: plan === 'enterprise' ? 500 : 50,
      });
      setIssued((prev) => [rec, ...prev]);
      setCustomerName('');
      setCustomerEmail('');
      setMsg(`Licencia Ed25519 generada para ${rec.customer_name}. Cópiala y entrégala para su despliegue Self-Hosted.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error emitiendo licencia');
    }
  };

  const handleRevoke = async (id: string) => {
    setErr('');
    try {
      const upd = await api.revokeLicense(id);
      setIssued((prev) => prev.map((x) => (x.id === id ? upd : x)));
      setMsg(`Licencia de ${upd.customer_name} revocada. Su servidor Self-Hosted pasará a solo lectura.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error revocando licencia');
    }
  };

  const handleRenew = async (id: string) => {
    setErr('');
    try {
      const upd = await api.renewLicense(id, 365);
      setIssued((prev) => prev.map((x) => (x.id === id ? upd : x)));
      setMsg(`Licencia de ${upd.customer_name} renovada +365 días con nueva firma Ed25519.`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error renovando licencia');
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      const res = await api.activateLicense(activateToken);
      setActivateToken('');
      setMsg(res.message);
      load(true);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Licencia inválida');
    }
  };

  if (!status) return null;

  return (
    <div className="panel rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-violet-400" />
            Despliegue Self-Hosted y Licencias Ed25519
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {status.deployment_mode === 'saas_demo'
              ? 'Instancia Demo SaaS + Servidor de Licencias: emite claves firmadas Ed25519 para despliegues Self-Hosted.'
              : 'Instancia Self-Hosted Enterprise instalada en servidor privado del cliente.'}
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold uppercase ${
            status.valid
              ? 'bg-violet-500/12 border-violet-500/30 text-violet-300'
              : 'bg-red-500/12 border-red-500/30 text-red-300'
          }`}
        >
          {status.deployment_mode === 'saas_demo' ? 'SaaS Demo / Vendor' : `Self-Hosted · ${status.state}`}
        </span>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs animate-reveal-fade">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">
          {err}
        </div>
      )}

      {/* Vendor Public Key box */}
      <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <div className="text-slate-400 font-medium">
            Clave Pública Ed25519 del Proveedor (<code className="font-mono text-slate-300">docker-compose.selfhosted.yml</code>):
          </div>
          <div className="font-mono text-accent truncate mt-0.5">{status.vendor_public_key}</div>
        </div>
        <button
          type="button"
          onClick={() => copyText(status.vendor_public_key, 'pubkey')}
          className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs"
        >
          {copiedId === 'pubkey' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          Copiar clave pública
        </button>
      </div>

      {/* VENDOR MODE */}
      {status.deployment_mode === 'saas_demo' && isAdmin && (
        <div className="space-y-4">
          <form onSubmit={handleIssue} className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-4 rounded-xl bg-canvas border border-line-subtle">
            <input
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Empresa cliente"
              className="field-input lg:col-span-2 px-3 py-2 rounded-xl text-xs"
            />
            <input
              required
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="contacto@cliente.es"
              className="field-input lg:col-span-2 px-3 py-2 rounded-xl text-xs"
            />
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value as 'trial' | 'pro' | 'enterprise')}
              className="field-input px-3 py-2 rounded-xl text-xs"
            >
              <option value="trial">Trial (14-30d)</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
            <input
              type="number"
              min={1}
              max={1825}
              value={durationDays}
              onChange={(e) => setDurationDays(Number(e.target.value))}
              title="Días de validez"
              className="field-input px-3 py-2 rounded-xl text-xs font-mono"
            />
            <div className="sm:col-span-2 lg:col-span-6 flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span>Máx. usuarios:</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={maxUsers}
                  onChange={(e) => setMaxUsers(Number(e.target.value))}
                  className="field-input w-20 px-2.5 py-1 rounded-lg text-xs font-mono"
                />
              </div>
              <button type="submit" className="btn-primary px-4 py-2 rounded-xl text-xs font-semibold">
                Emitir Licencia Self-Hosted Ed25519
              </button>
            </div>
          </form>

          {issued.length > 0 && (
            <div className="space-y-2.5">
              {issued.map((lic) => (
                <div key={lic.id} className="p-3.5 rounded-xl bg-canvas border border-line-subtle space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Server className="w-4 h-4 text-violet-400" />
                      <span className="font-semibold text-white">{lic.customer_name}</span>
                      <span className="text-slate-400">({lic.customer_email})</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-semibold uppercase ${
                          lic.status === 'active'
                            ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-300'
                            : 'bg-red-500/12 border-red-500/25 text-red-300'
                        }`}
                      >
                        {lic.status} · {lic.plan}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyText(lic.license_token, lic.id)}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-accent text-[11px]"
                      >
                        {copiedId === lic.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        Copiar URK1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRenew(lic.id)}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-emerald-300 text-[11px]"
                      >
                        <RefreshCw className="w-3 h-3" />
                        +1 año
                      </button>
                      {lic.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(lic.id)}
                          className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/25 text-red-300 text-[11px]"
                        >
                          <Ban className="w-3 h-3" />
                          Revocar
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-[11px] font-mono text-slate-500 tabular-nums">
                    <span>Expira: {new Date(lic.expires_at).toLocaleDateString()}</span>
                    <span>Plazas: {lic.max_users} usr / {lic.max_audits} aud</span>
                    <span>
                      Heartbeat:{' '}
                      {lic.last_heartbeat_at
                        ? `${new Date(lic.last_heartbeat_at).toLocaleString()} (${lic.last_heartbeat_ip})`
                        : 'Sin conectar'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CLIENT SELF-HOSTED MODE */}
      {status.deployment_mode === 'self_hosted' && isAdmin && (
        <form onSubmit={handleActivate} className="space-y-3 p-4 rounded-xl bg-canvas border border-line-subtle">
          <div className="text-xs text-slate-300">
            <strong>Estado actual:</strong> {status.message} ({status.days_remaining} días restantes)
          </div>
          <textarea
            rows={2}
            required
            value={activateToken}
            onChange={(e) => setActivateToken(e.target.value)}
            placeholder="Pega aquí tu clave de licencia firmada URK1...."
            className="field-input w-full p-3 rounded-xl text-xs font-mono"
          />
          <div className="flex gap-2">
            <button type="submit" className="btn-primary px-4 py-2 rounded-xl text-xs font-semibold">
              Activar / Renovar licencia
            </button>
            <button
              type="button"
              onClick={() => load(true)}
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
            >
              Sincronizar Heartbeat
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
