import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileJson,
  HardDrive,
  Loader2,
  Server,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { api } from '../api';
import type { ConfigBundleAuditResult, TenantStorageConfig } from '../types';

interface Props {
  storageConfig?: TenantStorageConfig | null;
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

const DEMO_SERVER_SNAPSHOT = {
  server_name: 'srv-web-produccion-demo',
  os_info: 'Linux Ubuntu 24.04 LTS',
  secrets_scrubbed_locally: 1,
  files: [
    {
      filename: '/etc/ssh/sshd_config',
      content: 'Port 22\nPermitRootLogin yes\nPasswordAuthentication yes\nX11Forwarding yes\n',
    },
    {
      filename: '/etc/nginx/nginx.conf',
      content: 'server_tokens on;\nssl_protocols TLSv1 TLSv1.1 TLSv1.2;\nautoindex on;\n',
    },
    {
      filename: 'docker-compose.yml',
      content:
        'services:\n  web:\n    image: python:latest\n    privileged: true\n  db:\n    ports:\n      - "0.0.0.0:5432:5432"\n',
    },
    {
      filename: '.env',
      content: 'APP_DEBUG=true\nCORS_ORIGINS=*\nDB_PASSWORD=__URRAKA_REDACTED_SECRET__\n',
    },
  ],
};

export const ConfigAuditorPanel: React.FC<Props> = ({ storageConfig }) => {
  const [agentUrl, setAgentUrl] = useState(storageConfig?.local_agent_url || 'http://127.0.0.1:8787');
  const [scanDir, setScanDir] = useState('.');
  const [includeSysPaths, setIncludeSysPaths] = useState(true);
  const [bundleBusy, setBundleBusy] = useState(false);
  const [bundleResult, setBundleResult] = useState<ConfigBundleAuditResult | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const handleAutoScanLocalAgent = async () => {
    setBundleBusy(true);
    setError('');
    setMsg('');
    try {
      const snap = await api.scanLocalServerConfigs(agentUrl, scanDir, includeSysPaths);
      if (!snap.files || snap.files.length === 0) {
        setMsg(`El Agente Local revisó «${snap.scanned_directory}» pero no encontró archivos de configuración conocidos.`);
        return;
      }
      const audited = await api.analyzeServerConfigBundle({
        server_name: snap.server_name,
        os_info: snap.os_info,
        secrets_scrubbed_locally: snap.secrets_scrubbed_locally,
        files: snap.files,
      });
      setBundleResult(audited);
      setMsg(
        `¡Escaneo automático completado en «${audited.server_name}»! ${audited.files_scanned} archivos analizados ` +
          `(${snap.secrets_scrubbed_locally} secreto(s) censurados en tu propio PC antes de enviarse).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo ejecutar el escaneo automático en el Agente Local.');
    } finally {
      setBundleBusy(false);
    }
  };

  const handleUploadSnapshotJson = async (file: File | null) => {
    if (!file) return;
    setBundleBusy(true);
    setError('');
    setMsg('');
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed.files) || parsed.files.length === 0) {
        throw new Error('El snapshot JSON no contiene archivos de configuración ("files").');
      }
      const audited = await api.analyzeServerConfigBundle({
        server_name: parsed.server_name || file.name,
        os_info: parsed.os_info || '',
        secrets_scrubbed_locally: Number(parsed.secrets_scrubbed_locally || 0),
        files: parsed.files,
      });
      setBundleResult(audited);
      setMsg(
        `Snapshot «${file.name}» analizado: ${audited.files_scanned} archivo(s) del servidor «${audited.server_name}», nota ${audited.score}/100.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el archivo urraka_server_snapshot.json');
    } finally {
      setBundleBusy(false);
    }
  };

  const handleRunDemoSnapshot = async () => {
    setBundleBusy(true);
    setError('');
    setMsg('');
    try {
      const audited = await api.analyzeServerConfigBundle(DEMO_SERVER_SNAPSHOT);
      setBundleResult(audited);
      setMsg(
        `Demo de servidor completada: ${audited.files_scanned} archivos revisados (SSH, Nginx, Docker y .env con secreto censurado en origen).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error ejecutando la demostración de servidor.');
    } finally {
      setBundleBusy(false);
    }
  };

  const handleDownloadBundleFixGuide = () => {
    if (!bundleResult) return;
    const lines = [
      `# Informe de Endurecimiento Automático — ${bundleResult.server_name}`,
      '',
      `- **Sistema**: ${bundleResult.os_info || 'No especificado'}`,
      `- **Archivos analizados**: ${bundleResult.files_scanned} (${bundleResult.lines_scanned} líneas)`,
      `- **Puntuación Global**: **${bundleResult.score}/100 (${bundleResult.grade})**`,
      `- **Secretos censurados automáticamente**: ${bundleResult.secrets_redacted_count}`,
      '',
      '## Resumen de Nerdix',
      bundleResult.nerdix_summary,
      '',
      '## Correcciones por Archivo',
    ];
    for (const f of bundleResult.findings) {
      lines.push(`### [${f.severity.toUpperCase()}] ${f.filename} (Línea ${f.line}) · ${f.title}`);
      lines.push(`- **Línea detectada**: \`${f.line_preview}\``);
      lines.push(`- **Qué riesgo tiene**: ${f.plain_risk}`);
      lines.push('```');
      lines.push(f.secure_fix);
      lines.push('```');
      lines.push('');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown; charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Urraka_Servidor_${bundleResult.server_name.replace(/\s+/g, '_')}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const scoreTone = (s: number) => {
    if (s >= 85) return 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10';
    if (s >= 65) return 'text-cyan-300 border-cyan-500/40 bg-cyan-500/10';
    if (s >= 40) return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
    return 'text-red-400 border-red-500/40 bg-red-500/10';
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Server className="w-5 h-5 text-cyan-400" />
            Auditoría Automática de Configuraciones de Servidor (Sin Subir Contraseñas)
          </h3>
          <p className="text-xs text-slate-300 mt-0.5 max-w-3xl">
            Revisa automáticamente <strong>SSH, Nginx, Apache, Docker, Kubernetes, bases de datos y <code>.env</code></strong>{' '}
            censurando cualquier contraseña <strong>en el propio servidor</strong> antes de enviar el resumen a Urraka.
          </p>
        </div>
        <button
          type="button"
          disabled={bundleBusy}
          onClick={handleRunDemoSnapshot}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-bold transition"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Probar con servidor de ejemplo
        </button>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          {msg}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
      )}

      {/* === AUTOMATIC REAL-SERVER CONFIG SCANNING (LOCAL AGENT + 1-COMMAND SCRIPT) === */}
      <div className="grid lg:grid-cols-2 gap-5">
        {/* Card A: 1-Click Automatic Local Agent Scanner */}
        <div className="bg-slate-900 border border-cyan-500/30 rounded-2xl p-5 space-y-4">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-cyan-400" />
              Opción 1 · Escaneo Automático en tu PC / Servidor (Agente Local)
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              Tu Agente Local busca automáticamente archivos de configuración en una carpeta autorizada (y en{' '}
              <code>/etc/</code> en Linux), <strong>censura las contraseñas en tu propio equipo</strong> y muestra aquí el diagnóstico completo.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">URL del Agente Local</label>
              <input
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Carpeta a revisar</label>
              <input
                value={scanDir}
                onChange={(e) => setScanDir(e.target.value)}
                placeholder=". o C:\mi-servidor"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSysPaths}
              onChange={(e) => setIncludeSysPaths(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-cyan-500"
            />
            En Linux, revisar también rutas estándar del servidor (/etc/ssh, /etc/nginx, /etc/apache2, /etc/redis)
          </label>

          <button
            type="button"
            disabled={bundleBusy}
            onClick={handleAutoScanLocalAgent}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs transition"
          >
            {bundleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Server className="w-4 h-4" />}
            {bundleBusy ? 'Escaneando configuraciones del servidor...' : 'Escanear configuraciones de este equipo automáticamente'}
          </button>
        </div>

        {/* Card B: 1-Command Read-Only Collector Script (Linux / Windows) */}
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Terminal className="w-4 h-4 text-emerald-400" />
              Opción 2 · Script Ligero de 1 Comando (Cualquier Servidor Linux / Windows)
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              Sin instalar el Agente Local: descarga este script de <strong>solo lectura</strong>, ejecútalo en tu servidor
              (censura todas las contraseñas en origen) y carga el archivo <code>urraka_server_snapshot.json</code> resultante.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => api.downloadCollectorScript('linux')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-emerald-300"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar Script Linux (.sh)
            </button>
            <button
              type="button"
              onClick={() => api.downloadCollectorScript('windows')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-cyan-300"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar Script Windows (.ps1)
            </button>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-300 space-y-1">
            <div># Linux: bash urraka_config_collector.sh /ruta/proyecto</div>
            <div># Windows: .\urraka_config_collector.ps1 -ScanDir "C:\ruta"</div>
          </div>

          <label className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs cursor-pointer transition">
            <FileJson className="w-4 h-4" />
            Cargar urraka_server_snapshot.json y auditar todo el servidor
            <input
              type="file"
              className="hidden"
              accept=".json,application/json"
              onChange={(e) => handleUploadSnapshotJson(e.target.files?.[0] || null)}
            />
          </label>
        </div>
      </div>

      {/* === MULTI-FILE SERVER BUNDLE RESULTS === */}
      {bundleResult && (
        <div className="bg-slate-900 border border-cyan-500/40 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className={`px-4 py-3 rounded-2xl border text-center min-w-[96px] ${scoreTone(bundleResult.score)}`}>
                <div className="text-2xl font-extrabold">{bundleResult.score}</div>
                <div className="text-[10px] font-bold uppercase">{bundleResult.grade}</div>
              </div>
              <div>
                <h4 className="text-lg font-extrabold text-white flex items-center gap-2">
                  <Server className="w-5 h-5 text-cyan-400" />
                  Servidor: {bundleResult.server_name}
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  {bundleResult.os_info || 'SO genérico'} · {bundleResult.files_scanned} archivo(s) ({bundleResult.lines_scanned} líneas) ·{' '}
                  <strong className="text-amber-300">{bundleResult.findings_count} fallo(s)</strong>
                  {bundleResult.secrets_redacted_count > 0 && (
                    <span className="ml-2 text-emerald-400 font-semibold">
                      ({bundleResult.secrets_redacted_count} secreto(s) censurados en origen)
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadBundleFixGuide}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar Guía Completa del Servidor (.md)
            </button>
          </div>

          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 leading-relaxed">
            <div className="font-bold text-cyan-300 mb-1 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              Resumen de Nerdix ({bundleResult.provider_used})
            </div>
            <p className="whitespace-pre-line">{bundleResult.nerdix_summary}</p>
          </div>

          {/* Per-file summary pills */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {bundleResult.file_summaries.map((fs) => (
              <div
                key={fs.filename}
                className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-mono font-bold text-white truncate">{fs.filename}</div>
                  <div className="text-[10px] text-slate-400 uppercase">
                    {fs.detected_type} · {fs.findings_count} fallo(s)
                  </div>
                </div>
                <span className={`px-2 py-1 rounded-lg border font-mono font-bold text-xs ${scoreTone(fs.score)}`}>
                  {fs.score}/100
                </span>
              </div>
            ))}
          </div>

          {/* Consolidated findings */}
          {bundleResult.findings.length > 0 && (
            <div className="space-y-3">
              {bundleResult.findings.map((f, idx) => (
                <div key={`${f.filename}-${f.rule_id}-${f.line}-${idx}`} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${SEV_STYLE[f.severity]}`}>
                        {SEV_LABEL[f.severity] || f.severity}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono text-cyan-300 text-[11px]">
                        {f.filename} · Línea {f.line}
                      </span>
                      <span className="font-bold text-white">{f.title}</span>
                    </div>
                    <span className="text-[10px] font-mono text-violet-300">{f.mapped_controls.join(' · ')}</span>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-red-200 break-all">
                    {f.line_preview}
                  </div>
                  <p className="text-slate-300">
                    <strong className="text-amber-200">Qué riesgo tiene:</strong> {f.plain_risk}
                  </p>
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                    <div className="text-[11px] font-bold text-emerald-300 mb-0.5">Configuración segura recomendada:</div>
                    <pre className="font-mono text-[11px] text-emerald-100 whitespace-pre-wrap">{f.secure_fix}</pre>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
