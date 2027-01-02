import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  Lock,
  Mail,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import { ComplianceRing } from './ui/ComplianceRing';
import type { OsintReport } from '../types';

interface Props {
  auditId: string | null;
  readOnly: boolean;
}

const SEV_STYLE: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-300 border-red-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-slate-700 text-slate-300 border-slate-600',
};

const SEV_LABEL: Record<string, string> = {
  critical: 'Crítico',
  high: 'Alto',
  medium: 'Medio',
  low: 'Bajo',
};

function normalizeOsintReport(raw: unknown): OsintReport | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.domain !== 'string') return null;
  const dns = (r.dns && typeof r.dns === 'object' ? r.dns : {}) as Record<string, unknown>;
  const rdap = (r.rdap && typeof r.rdap === 'object' ? r.rdap : {}) as Record<string, unknown>;
  const tls = (r.tls && typeof r.tls === 'object' ? r.tls : {}) as Record<string, unknown>;
  const http = (r.http && typeof r.http === 'object' ? r.http : {}) as Record<string, unknown>;
  return {
    id: r.id,
    audit_id: typeof r.audit_id === 'string' ? r.audit_id : null,
    domain: r.domain,
    score: typeof r.score === 'number' && Number.isFinite(r.score) ? Math.max(0, Math.min(100, r.score)) : 0,
    grade: typeof r.grade === 'string' ? r.grade : 'N/A',
    provider_used: typeof r.provider_used === 'string' ? r.provider_used : 'nerdix',
    nerdix_summary: typeof r.nerdix_summary === 'string' ? r.nerdix_summary : '',
    dns: {
      a: Array.isArray(dns.a) ? dns.a.filter((x): x is string => typeof x === 'string') : [],
      aaaa: Array.isArray(dns.aaaa) ? dns.aaaa.filter((x): x is string => typeof x === 'string') : [],
      mx: Array.isArray(dns.mx) ? dns.mx.filter((x): x is string => typeof x === 'string') : [],
      ns: Array.isArray(dns.ns) ? dns.ns.filter((x): x is string => typeof x === 'string') : [],
      caa: Array.isArray(dns.caa) ? dns.caa.filter((x): x is string => typeof x === 'string') : [],
      txt_count: typeof dns.txt_count === 'number' ? dns.txt_count : 0,
      spf: typeof dns.spf === 'string' ? dns.spf : '',
      dmarc: typeof dns.dmarc === 'string' ? dns.dmarc : '',
      dmarc_policy: typeof dns.dmarc_policy === 'string' ? dns.dmarc_policy : 'missing',
      mail_provider: typeof dns.mail_provider === 'string' ? dns.mail_provider : 'Desconocido',
    },
    rdap: {
      available: Boolean(rdap.available),
      registrar: typeof rdap.registrar === 'string' ? rdap.registrar : '',
      created_at: typeof rdap.created_at === 'string' ? rdap.created_at : '',
      expires_at: typeof rdap.expires_at === 'string' ? rdap.expires_at : '',
      updated_at: typeof rdap.updated_at === 'string' ? rdap.updated_at : '',
      statuses: Array.isArray(rdap.statuses) ? rdap.statuses.filter((x): x is string => typeof x === 'string') : [],
    },
    tls: {
      available: Boolean(tls.available),
      issuer: typeof tls.issuer === 'string' ? tls.issuer : '',
      subject_cn: typeof tls.subject_cn === 'string' ? tls.subject_cn : '',
      not_before: typeof tls.not_before === 'string' ? tls.not_before : '',
      not_after: typeof tls.not_after === 'string' ? tls.not_after : '',
      days_until_expiry: typeof tls.days_until_expiry === 'number' ? tls.days_until_expiry : null,
      protocol: typeof tls.protocol === 'string' ? tls.protocol : '',
      san_count: typeof tls.san_count === 'number' ? tls.san_count : 0,
      san_sample: Array.isArray(tls.san_sample) ? tls.san_sample.filter((x): x is string => typeof x === 'string') : [],
      error: typeof tls.error === 'string' ? tls.error : undefined,
    },
    http: {
      reachable: Boolean(http.reachable),
      final_url: typeof http.final_url === 'string' ? http.final_url : '',
      status_code: typeof http.status_code === 'number' ? http.status_code : 0,
      https_enforced: Boolean(http.https_enforced),
      server_banner: typeof http.server_banner === 'string' ? http.server_banner : '',
      powered_by: typeof http.powered_by === 'string' ? http.powered_by : '',
      present_headers: Array.isArray(http.present_headers)
        ? http.present_headers.filter(
            (h): h is { header: string; description: string; value: string } =>
              Boolean(h && typeof h === 'object' && 'header' in h)
          )
        : [],
      missing_headers: Array.isArray(http.missing_headers)
        ? http.missing_headers.filter(
            (h): h is { header: string; description: string; severity: string } =>
              Boolean(h && typeof h === 'object' && 'header' in h)
          )
        : [],
      has_security_txt: Boolean(http.has_security_txt),
      has_robots_txt: Boolean(http.has_robots_txt),
    },
    subdomains: Array.isArray(r.subdomains) ? r.subdomains.filter((x): x is string => typeof x === 'string') : [],
    findings: Array.isArray(r.findings)
      ? r.findings.filter((f): f is OsintReport['findings'][number] => Boolean(f && typeof f === 'object' && 'title' in f))
      : [],
    mapped_controls: Array.isArray(r.mapped_controls)
      ? r.mapped_controls.filter((x): x is string => typeof x === 'string')
      : [],
    created_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
  };
}

export const OsintDomainTab: React.FC<Props> = ({ auditId, readOnly }) => {
  const [reports, setReports] = useState<OsintReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    try {
      const rawList = await api.listOsintReports();
      const list = Array.isArray(rawList)
        ? rawList.map(normalizeOsintReport).filter((r): r is OsintReport => r !== null)
        : [];
      setReports(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, []);

  const activeReport = reports.find((r) => r.id === selectedId) || reports[0] || null;

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!domainInput.trim()) return;
    setRunning(true);
    setError('');
    setMsg('');
    try {
      const createdRaw = await api.analyzeOsintDomain(domainInput.trim(), auditId);
      const created = normalizeOsintReport(createdRaw);
      if (!created) {
        throw new Error('Respuesta OSINT con formato inesperado.');
      }
      setReports((prev) => [created, ...prev]);
      setSelectedId(created.id);
      setDomainInput('');
      setMsg(`Información pública recopilada para «${created.domain}» — Puntuación: ${created.score}/100 (${created.grade}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo analizar el dominio');
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteOsintReport(id);
      const next = reports.filter((r) => r.id !== id);
      setReports(next);
      if (selectedId === id) {
        setSelectedId(next[0]?.id || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error eliminando informe OSINT');
    }
  };

  const scoreColor = (score: number) => {
    if (score >= 85) return 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10';
    if (score >= 65) return 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10';
    if (score >= 45) return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
    return 'text-red-400 border-red-500/40 bg-red-500/10';
  };

  return (
    <div className="space-y-6">
      {/* Search / Input Hero Card */}
      <div className="panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-accent" />
              Asistente OSINT · Reconocimiento Pasivo de Dominio
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Escribe cualquier dominio público (ej. <code className="font-mono text-slate-300">tuempresa.es</code>) y Urraka recopila su exposición
              pública visible en Internet: <strong className="text-slate-200">servidores DNS, SPF/DMARC, registro RDAP, certificado HTTPS, cabeceras web y subdominios públicos</strong>. 100% pasivo y no intrusivo.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-mono text-[11px] font-semibold">
            100% PASIVO · OSINT
          </span>
        </div>

        {!readOnly && (
          <form onSubmit={handleScan} className="space-y-3">
            <div className="flex flex-wrap gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  required
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="Introduce un dominio público (ej. incibe.es, miempresa.com...)"
                  className="field-input w-full pl-10 pr-4 py-2.5 rounded-xl text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={running || !domainInput.trim()}
                className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl disabled:opacity-50 font-semibold text-xs"
              >
                {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                {running ? 'Recopilando inteligencia...' : 'Investigar dominio con Nerdix'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span>Ejemplos rápidos:</span>
              {['incibe.es', 'github.com', 'cloudflare.com'].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setDomainInput(ex)}
                  className="btn-secondary px-2.5 py-0.5 rounded-lg text-accent font-mono text-[11px]"
                >
                  {ex}
                </button>
              ))}
            </div>
          </form>
        )}

        {msg && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs flex items-center gap-2 animate-reveal-fade">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">{error}</div>
        )}
      </div>

      {/* History Pills */}
      {reports.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Historial:</span>
          {reports.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              className={`btn-tactile px-3 py-1.5 rounded-lg border text-xs font-mono tabular-nums ${
                activeReport?.id === r.id
                  ? 'bg-surface-3 border-line text-white font-semibold'
                  : 'bg-surface-1 border-line-subtle text-slate-400 hover:text-white hover:border-line'
              }`}
            >
              {r.domain} ({r.score}/100)
            </button>
          ))}
        </div>
      )}

      {/* Active Organized OSINT Report */}
      {!activeReport ? (
        <div className="p-10 rounded-2xl bg-surface-1/50 border border-dashed border-line-subtle text-center text-xs text-slate-400">
          Aún no has analizado ningún dominio. Prueba con uno de los ejemplos rápidos o escribe tu propio dominio arriba.
        </div>
      ) : (
        <div className="space-y-5 animate-reveal-up">
          {/* Top Score & Nerdix Summary */}
          <div className="panel rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex flex-col items-center gap-1">
                  <ComplianceRing value={activeReport.score} size={66} strokeWidth={5} />
                  <span className={`px-2 py-0.5 rounded-md border font-mono text-[9px] font-bold uppercase ${scoreColor(activeReport.score)}`}>
                    {activeReport.grade}
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-xl font-extrabold text-white font-mono">{activeReport.domain}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Consultado el {new Date(activeReport.created_at).toLocaleString()} · Motor: {activeReport.provider_used}
                  </p>
                  {activeReport.mapped_controls.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {activeReport.mapped_controls.map((c) => (
                        <span key={c} className="px-2 py-0.5 rounded bg-surface-2 border border-line-subtle text-violet-300 font-mono text-[10px]">
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => api.downloadOsintMarkdown(activeReport.id, activeReport.domain)}
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar Dossier (.md)
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleDelete(activeReport.id)}
                    className="p-2 rounded-lg bg-surface-2 hover:bg-red-500/15 text-slate-400 hover:text-red-400 transition-colors"
                    title="Eliminar informe"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-canvas border border-line-subtle">
              <div className="font-mono text-[10px] uppercase tracking-wider font-semibold text-accent mb-1.5 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Resumen ejecutivo de Nerdix
              </div>
              <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line">{activeReport.nerdix_summary}</p>
            </div>
          </div>

          {/* 4 Organized Intelligence Cards */}
          <div className="grid md:grid-cols-2 gap-4 stagger-list">
            {/* 1. DNS & RDAP */}
            <div className="panel interactive-card rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-display font-bold text-white flex items-center gap-2 text-sm">
                <Server className="w-4 h-4 text-accent" />
                1. Servidores y Registro (DNS / RDAP)
              </h4>
              <div className="space-y-1.5 text-slate-300">
                <div>
                  <span className="text-slate-500">IPs públicas (A):</span>{' '}
                  <span className="font-mono text-white">{activeReport.dns.a?.join(', ') || 'No detectado'}</span>
                </div>
                <div>
                  <span className="text-slate-500">Servidores DNS (NS):</span>{' '}
                  <span className="font-mono text-accent">{activeReport.dns.ns?.slice(0, 4).join(', ') || 'No detectado'}</span>
                </div>
                <div>
                  <span className="text-slate-500">Registrador (RDAP):</span>{' '}
                  <span className="text-white">{activeReport.rdap.registrar || 'No público / No disponible'}</span>
                </div>
                <div className="flex flex-wrap gap-4">
                  <span>
                    <span className="text-slate-500">Alta:</span>{' '}
                    <span className="font-mono tabular-nums">{activeReport.rdap.created_at ? activeReport.rdap.created_at.slice(0, 10) : '—'}</span>
                  </span>
                  <span>
                    <span className="text-slate-500">Caduca:</span>{' '}
                    <span className="font-mono tabular-nums">{activeReport.rdap.expires_at ? activeReport.rdap.expires_at.slice(0, 10) : '—'}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Email Security */}
            <div className="panel interactive-card rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-display font-bold text-white flex items-center gap-2 text-sm">
                <Mail className="w-4 h-4 text-emerald-400" />
                2. Seguridad del Correo (SPF / DMARC)
              </h4>
              <div className="space-y-2 text-slate-300">
                <div>
                  <span className="text-slate-500">Proveedor de correo:</span>{' '}
                  <span className="font-semibold text-white">{activeReport.dns.mail_provider || 'Desconocido'}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold ${
                      activeReport.dns.spf
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                        : 'bg-red-500/12 border-red-500/30 text-red-300'
                    }`}
                  >
                    SPF: {activeReport.dns.spf ? 'OK ✓' : 'Falta ✕'}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold ${
                      activeReport.dns.dmarc_policy === 'reject' || activeReport.dns.dmarc_policy === 'quarantine'
                        ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                        : activeReport.dns.dmarc_policy === 'none'
                          ? 'bg-amber-500/12 border-amber-500/30 text-amber-200'
                          : 'bg-red-500/12 border-red-500/30 text-red-300'
                    }`}
                  >
                    DMARC: {activeReport.dns.dmarc_policy || 'missing'}
                  </span>
                </div>
                {activeReport.dns.spf && (
                  <div className="p-2 rounded-lg bg-canvas border border-line-subtle font-mono text-[10px] text-slate-400 break-all">
                    {activeReport.dns.spf}
                  </div>
                )}
              </div>
            </div>

            {/* 3. HTTPS / TLS Certificate */}
            <div className="panel interactive-card rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-display font-bold text-white flex items-center gap-2 text-sm">
                <Lock className="w-4 h-4 text-violet-400" />
                3. Certificado de Cifrado (HTTPS / TLS)
              </h4>
              {activeReport.tls.available ? (
                <div className="space-y-1.5 text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/30 text-emerald-300 font-mono text-[11px] font-semibold">
                      HTTPS Válido ✓
                    </span>
                    <span className="font-mono text-accent">{activeReport.tls.protocol}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Emisor:</span>{' '}
                    <span className="text-white">{activeReport.tls.issuer || 'Desconocido'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Caducidad:</span>{' '}
                    <span className="font-mono text-white tabular-nums">
                      {activeReport.tls.not_after} ({activeReport.tls.days_until_expiry ?? '?'} días)
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Dominios cubiertos (SANs):</span>{' '}
                    <span className="font-mono tabular-nums">{activeReport.tls.san_count || 0}</span>
                  </div>
                </div>
              ) : (
                <div className="text-red-300">
                  No se pudo validar un certificado HTTPS en el puerto 443 ({activeReport.tls.error || 'sin respuesta'}).
                </div>
              )}
            </div>

            {/* 4. HTTP Security Headers */}
            <div className="panel interactive-card rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-display font-bold text-white flex items-center gap-2 text-sm">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                4. Protecciones Web (Cabeceras HTTP)
              </h4>
              {activeReport.http.reachable ? (
                <div className="space-y-2">
                  <div className="text-slate-300">
                    <span className="text-slate-500">URL final:</span>{' '}
                    <span className="font-mono text-accent break-all">{activeReport.http.final_url}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(activeReport.http.present_headers || []).map((h) => (
                      <span key={h.header} className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-300 font-mono text-[10px]">
                        ✓ {h.header}
                      </span>
                    ))}
                    {(activeReport.http.missing_headers || []).map((h) => (
                      <span key={h.header} className="px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-200 font-mono text-[10px]">
                        ✕ {h.header}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    security.txt: <strong className="text-white">{activeReport.http.has_security_txt ? 'Sí' : 'No'}</strong> ·{' '}
                    robots.txt: <strong className="text-white">{activeReport.http.has_robots_txt ? 'Sí' : 'No'}</strong>
                  </div>
                </div>
              ) : (
                <div className="text-slate-400">No se recibió respuesta web HTTPS para inspeccionar cabeceras.</div>
              )}
            </div>
          </div>

          {/* Public Subdomains */}
          <div className="panel rounded-2xl p-5 space-y-3">
            <h4 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-accent" />
              Subdominios Públicos (Certificate Transparency · {activeReport.subdomains.length})
            </h4>
            {activeReport.subdomains.length === 0 ? (
              <p className="text-xs text-slate-400">
                No se encontraron subdominios adicionales públicos en los registros consultados.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {activeReport.subdomains.map((sub) => {
                  const sensitive = /(dev\.|test\.|staging\.|old\.|admin\.|vpn\.|backup\.)/i.test(sub);
                  return (
                    <span
                      key={sub}
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] ${
                        sensitive
                          ? 'bg-amber-500/12 border-amber-500/35 text-amber-200'
                          : 'bg-canvas border-line-subtle text-slate-300'
                      }`}
                    >
                      {sub}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recommendations */}
          <div className="panel rounded-2xl p-6 space-y-3">
            <h4 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Puntos a Mejorar ({activeReport.findings.length})
            </h4>
            {activeReport.findings.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs">
                ¡Muy buen resultado! No se encontraron debilidades evidentes en la información pública de este dominio.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeReport.findings.map((f, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold uppercase ${SEV_STYLE[f.severity]}`}>
                        {SEV_LABEL[f.severity] || f.severity}
                      </span>
                      <span className="text-slate-500">{f.category}</span>
                      <span className="font-semibold text-white">{f.title}</span>
                    </div>
                    <p className="text-slate-300">
                      <strong className="text-amber-200">Qué significa:</strong> {f.plain_explanation}
                    </p>
                    <p className="text-slate-400">
                      <strong className="text-emerald-300">Cómo mejorarlo:</strong> {f.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
