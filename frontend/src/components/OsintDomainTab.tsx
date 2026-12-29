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

export const OsintDomainTab: React.FC<Props> = ({ auditId, readOnly }) => {
  const [reports, setReports] = useState<OsintReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    try {
      const list = await api.listOsintReports();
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
      const created = await api.analyzeOsintDomain(domainInput.trim(), auditId);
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
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Globe className="w-5 h-5 text-cyan-400" />
              Asistente OSINT · Información Pública de un Dominio
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-3xl">
              Escribe cualquier dominio público (ej. <code>tuempresa.es</code>) y Urraka recopila y organiza su información
              pública visible en Internet: <strong>servidores DNS, protección de correo (SPF/DMARC), registro del dominio (RDAP),
              certificado HTTPS, cabeceras de seguridad web y subdominios públicos</strong>. Es 100% pasivo y legal (sin ataques ni escaneos intrusivos).
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            100% Pasivo · Fuentes Públicas
          </span>
        </div>

        {!readOnly && (
          <form onSubmit={handleScan} className="space-y-3">
            <div className="flex flex-wrap gap-2.5">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  required
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="Introduce un dominio público (ej. incibe.es, miempresa.com...)"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                />
              </div>
              <button
                type="submit"
                disabled={running || !domainInput.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs transition"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {running ? 'Recopilando información pública...' : 'Investigar dominio con Nerdix'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>Ejemplos rápidos:</span>
              {['incibe.es', 'github.com', 'cloudflare.com'].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setDomainInput(ex)}
                  className="px-2.5 py-0.5 rounded-full bg-slate-950 border border-slate-800 hover:border-cyan-400 text-cyan-300 font-mono"
                >
                  {ex}
                </button>
              ))}
            </div>
          </form>
        )}

        {msg && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
        )}
      </div>

      {/* History Pills */}
      {reports.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400 font-semibold">Dominios investigados:</span>
          {reports.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono transition ${
                activeReport?.id === r.id
                  ? 'bg-cyan-500/15 border-cyan-400 text-white font-bold'
                  : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {r.domain} ({r.score}/100)
            </button>
          ))}
        </div>
      )}

      {/* Active Organized OSINT Report */}
      {!activeReport ? (
        <div className="p-10 rounded-2xl bg-slate-900/50 border border-dashed border-slate-800 text-center text-xs text-slate-400">
          Aún no has analizado ningún dominio. Prueba con uno de los ejemplos rápidos o escribe tu propio dominio arriba.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top Score & Nerdix Plain-Spanish Summary */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className={`px-4 py-3 rounded-2xl border text-center min-w-[100px] ${scoreColor(activeReport.score)}`}>
                  <div className="text-2xl font-extrabold">{activeReport.score}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wider">{activeReport.grade}</div>
                </div>
                <div>
                  <h3 className="text-xl font-extrabold text-white font-mono">{activeReport.domain}</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Consultado el {new Date(activeReport.created_at).toLocaleString()} · Asistente: {activeReport.provider_used}
                  </p>
                  {activeReport.mapped_controls.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {activeReport.mapped_controls.map((c) => (
                        <span key={c} className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-violet-300 font-mono text-[10px]">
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar Dossier (.md)
                </button>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleDelete(activeReport.id)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-red-500/20 text-red-400"
                    title="Eliminar informe"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-xs font-bold text-cyan-300 mb-1 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                Resumen sencillo de Nerdix
              </div>
              <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">{activeReport.nerdix_summary}</p>
            </div>
          </div>

          {/* 4 Organized Intelligence Cards */}
          <div className="grid md:grid-cols-2 gap-4">
            {/* 1. DNS & RDAP */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-bold text-white flex items-center gap-2 text-sm">
                <Server className="w-4 h-4 text-cyan-400" />
                1. Servidores y Registro del Dominio (DNS / RDAP)
              </h4>
              <div className="space-y-1.5 text-slate-300">
                <div>
                  <span className="text-slate-400">IPs públicas (A):</span>{' '}
                  <span className="font-mono text-white">{activeReport.dns.a?.join(', ') || 'No detectado'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Servidores DNS (NS):</span>{' '}
                  <span className="font-mono text-cyan-300">{activeReport.dns.ns?.slice(0, 4).join(', ') || 'No detectado'}</span>
                </div>
                <div>
                  <span className="text-slate-400">Registrador (RDAP):</span>{' '}
                  <span className="text-white">{activeReport.rdap.registrar || 'No público / No disponible'}</span>
                </div>
                <div className="flex flex-wrap gap-4">
                  <span>
                    <span className="text-slate-400">Alta:</span>{' '}
                    <span className="font-mono">{activeReport.rdap.created_at ? activeReport.rdap.created_at.slice(0, 10) : '—'}</span>
                  </span>
                  <span>
                    <span className="text-slate-400">Caduca:</span>{' '}
                    <span className="font-mono">{activeReport.rdap.expires_at ? activeReport.rdap.expires_at.slice(0, 10) : '—'}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Email Security (MX / SPF / DMARC) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-bold text-white flex items-center gap-2 text-sm">
                <Mail className="w-4 h-4 text-emerald-400" />
                2. Seguridad del Correo (Anti-Suplantación)
              </h4>
              <div className="space-y-2 text-slate-300">
                <div>
                  <span className="text-slate-400">Proveedor de correo:</span>{' '}
                  <span className="font-bold text-white">{activeReport.dns.mail_provider || 'Desconocido'}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-semibold ${
                      activeReport.dns.spf
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-red-500/15 border-red-500/40 text-red-300'
                    }`}
                  >
                    SPF: {activeReport.dns.spf ? 'Configurado ✓' : 'Falta ✕'}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-semibold ${
                      activeReport.dns.dmarc_policy === 'reject' || activeReport.dns.dmarc_policy === 'quarantine'
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : activeReport.dns.dmarc_policy === 'none'
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                          : 'bg-red-500/15 border-red-500/40 text-red-300'
                    }`}
                  >
                    DMARC: {activeReport.dns.dmarc_policy || 'missing'}
                  </span>
                </div>
                {activeReport.dns.spf && (
                  <div className="p-2 rounded bg-slate-950 font-mono text-[10px] text-slate-400 break-all">
                    {activeReport.dns.spf}
                  </div>
                )}
              </div>
            </div>

            {/* 3. HTTPS / TLS Certificate */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-bold text-white flex items-center gap-2 text-sm">
                <Lock className="w-4 h-4 text-violet-400" />
                3. Certificado de Cifrado Web (HTTPS / TLS)
              </h4>
              {activeReport.tls.available ? (
                <div className="space-y-1.5 text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">HTTPS Válido ✓</span>
                    <span className="font-mono text-cyan-300">{activeReport.tls.protocol}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Emisor:</span>{' '}
                    <span className="text-white">{activeReport.tls.issuer || 'Desconocido'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Caducidad:</span>{' '}
                    <span className="font-mono text-white">
                      {activeReport.tls.not_after} ({activeReport.tls.days_until_expiry ?? '?'} días restantes)
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Dominios cubiertos (SANs):</span>{' '}
                    <span className="font-mono">{activeReport.tls.san_count || 0}</span>
                  </div>
                </div>
              ) : (
                <div className="text-red-300">
                  No se pudo validar un certificado HTTPS en el puerto 443 ({activeReport.tls.error || 'sin respuesta'}).
                </div>
              )}
            </div>

            {/* 4. HTTP Security Headers */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs">
              <h4 className="font-bold text-white flex items-center gap-2 text-sm">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                4. Protecciones Web (Cabeceras HTTP)
              </h4>
              {activeReport.http.reachable ? (
                <div className="space-y-2">
                  <div className="text-slate-300">
                    <span className="text-slate-400">URL final:</span>{' '}
                    <span className="font-mono text-cyan-300 break-all">{activeReport.http.final_url}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(activeReport.http.present_headers || []).map((h) => (
                      <span key={h.header} className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-mono text-[10px]">
                        ✓ {h.header}
                      </span>
                    ))}
                    {(activeReport.http.missing_headers || []).map((h) => (
                      <span key={h.header} className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 font-mono text-[10px]">
                        ✕ {h.header}
                      </span>
                    ))}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    security.txt: <strong className="text-white">{activeReport.http.has_security_txt ? 'Sí ✓' : 'No'}</strong> ·
                    robots.txt: <strong className="text-white">{activeReport.http.has_robots_txt ? 'Sí ✓' : 'No'}</strong>
                  </div>
                </div>
              ) : (
                <div className="text-slate-400">No se recibió respuesta web HTTPS para inspeccionar cabeceras.</div>
              )}
            </div>
          </div>

          {/* Public Subdomains (Certificate Transparency) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Globe className="w-4 h-4 text-cyan-400" />
              Subdominios Públicos Visibles en Registros de Certificados ({activeReport.subdomains.length})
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
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                          : 'bg-slate-950 border-slate-800 text-slate-300'
                      }`}
                    >
                      {sub}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {/* Organized Plain-Spanish Recommendations */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3">
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              Puntos a Mejorar ({activeReport.findings.length})
            </h4>
            {activeReport.findings.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs">
                ¡Muy buen resultado! No se encontraron debilidades evidentes en la información pública de este dominio.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeReport.findings.map((f, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${SEV_STYLE[f.severity]}`}>
                        {SEV_LABEL[f.severity] || f.severity}
                      </span>
                      <span className="text-slate-400">{f.category}</span>
                      <span className="font-bold text-white">{f.title}</span>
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
