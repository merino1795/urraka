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
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-violet-400" />
            Despliegue Self-Hosted y Control Criptográfico de Suscripciones (Ed25519)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {status.deployment_mode === 'saas_demo'
              ? 'Instancia Demo SaaS + Servidor de Licencias: emite claves firmadas Ed25519 para clientes que instalen Urraka en su propio servidor.'
              : 'Instancia Self-Hosted Enterprise instalada en servidor privado del cliente.'}
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full border text-xs font-bold uppercase ${
            status.valid
              ? 'bg-violet-500/15 border-violet-500/40 text-violet-300'
              : 'bg-red-500/15 border-red-500/40 text-red-300'
          }`}
        >
          {status.deployment_mode === 'saas_demo' ? 'SaaS Demo / Vendor' : `Self-Hosted · ${status.state}`}
        </span>
      </div>

      {msg && <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{err}</div>}

      {/* Vendor Public Key box */}
      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <div className="text-slate-400 font-semibold">Clave Pública Ed25519 del Proveedor (para <code>docker-compose.selfhosted.yml</code>):</div>
          <div className="font-mono text-cyan-300 truncate">{status.vendor_public_key}</div>
        </div>
        <button
          type="button"
          onClick={() => copyText(status.vendor_public_key, 'pubkey')}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs"
        >
          {copiedId === 'pubkey' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          Copiar clave pública
        </button>
      </div>

      {/* VENDOR MODE: Issue & manage client self-hosted licenses */}
      {status.deployment_mode === 'saas_demo' && isAdmin && (
        <div className="space-y-4">
          <form onSubmit={handleIssue} className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-4 rounded-xl bg-slate-950/70 border border-slate-800">
            <input
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Empresa cliente"
              className="lg:col-span-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <input
              required
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="contacto@cliente.es"
              className="lg:col-span-2 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value as 'trial' | 'pro' | 'enterprise')}
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white"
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
              className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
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
                  className="w-20 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold"
              >
                Emitir Licencia Self-Hosted Ed25519
              </button>
            </div>
          </form>

          {issued.length > 0 && (
            <div className="space-y-2.5">
              {issued.map((lic) => (
                <div key={lic.id} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Server className="w-4 h-4 text-violet-400" />
                      <span className="font-bold text-white">{lic.customer_name}</span>
                      <span className="text-slate-400">({lic.customer_email})</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          lic.status === 'active' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {lic.status} · {lic.plan}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyText(lic.license_token, lic.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300"
                      >
                        {copiedId === lic.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        Copiar URK1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRenew(lic.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300"
                      >
                        <RefreshCw className="w-3 h-3" />
                        +1 año
                      </button>
                      {lic.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(lic.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300"
                        >
                          <Ban className="w-3 h-3" />
                          Revocar
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 text-[11px] text-slate-400">
                    <span>Expira: {new Date(lic.expires_at).toLocaleDateString()}</span>
                    <span>Plazas: {lic.max_users} usuarios / {lic.max_audits} auditorías</span>
                    <span>
                      Último heartbeat:{' '}
                      {lic.last_heartbeat_at
                        ? `${new Date(lic.last_heartbeat_at).toLocaleString()} (${lic.last_heartbeat_ip})`
                        : 'Aún sin conectar'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* CLIENT SELF-HOSTED MODE: Activate / Renew subscription */}
      {status.deployment_mode === 'self_hosted' && isAdmin && (
        <form onSubmit={handleActivate} className="space-y-3 p-4 rounded-xl bg-slate-950 border border-slate-800">
          <div className="text-xs text-slate-300">
            <strong>Estado actual:</strong> {status.message} ({status.days_remaining} días restantes)
          </div>
          <textarea
            rows={2}
            required
            value={activateToken}
            onChange={(e) => setActivateToken(e.target.value)}
            placeholder="Pega aquí tu clave de licencia firmada URK1...."
            className="w-full p-3 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-white"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-bold"
            >
              Activar / Renovar licencia
            </button>
            <button
              type="button"
              onClick={() => load(true)}
              className="px-4 py-2 rounded-lg border border-slate-700 hover:border-cyan-400 text-slate-200 text-xs font-semibold"
            >
              Sincronizar Heartbeat ahora
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
