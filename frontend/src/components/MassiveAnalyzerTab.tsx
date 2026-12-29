import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileSearch,
  HardDrive,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { api } from '../api';
import type { DocumentAnalysis, TenantStorageConfig } from '../types';
import { type ClientScanProgress, scanGiantFileInBrowser } from '../utils/clientMassiveScanner';

interface Props {
  auditId: string;
  storageConfig: TenantStorageConfig | null;
  readOnly: boolean;
  onApplied: () => Promise<void>;
}

type ScanMode = 'browser_stream' | 'cloud' | 'local_disk';

const SEV_STYLE: Record<string, string> = {
  critical: 'bg-red-500/20 text-red-300 border-red-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-slate-700 text-slate-300 border-slate-600',
};

const CLOUD_SAFE_LIMIT_BYTES = 150 * 1024 * 1024; // Auto-switch to zero-upload browser stream above 150 MB

export const MassiveAnalyzerTab: React.FC<Props> = ({ auditId, storageConfig, readOnly, onApplied }) => {
  const [analyses, setAnalyses] = useState<DocumentAnalysis[]>([]);
  const [scanMode, setScanMode] = useState<ScanMode>('browser_stream');
  const [file, setFile] = useState<File | null>(null);
  const [localDiskPath, setLocalDiskPath] = useState('');
  const [localAgentUrl, setLocalAgentUrl] = useState(storageConfig?.local_agent_url || 'http://127.0.0.1:8787');
  const [userFocus, setUserFocus] = useState('');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ClientScanProgress | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const list = await api.listAnalyses(auditId);
      setAnalyses(list);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, [auditId]);

  useEffect(() => {
    if (storageConfig?.local_agent_url) {
      setLocalAgentUrl(storageConfig.local_agent_url);
    }
  }, [storageConfig?.local_agent_url]);

  const handleFileChange = (picked: File | null) => {
    setFile(picked);
    setNoticeMsg('');
    if (!picked) return;
    const isPdf = picked.name.toLowerCase().endsWith('.pdf');
    if (picked.size > CLOUD_SAFE_LIMIT_BYTES) {
      setScanMode('browser_stream');
      setNoticeMsg(
        `Archivo gigante detectado (${(picked.size / (1024 * 1024)).toFixed(1)} MB). Se ha activado el modo Streaming Local (0 bytes subidos, sin límite de 500 MB).` +
          (isPdf
            ? ' Si es un PDF comprimido de +55.000 páginas y varios GB, también puedes usar «Agente Local en Disco» para lectura directa página a página sin límite.'
            : '')
      );
    } else if (isPdf && picked.size <= CLOUD_SAFE_LIMIT_BYTES) {
      // For compressed PDFs <= 150 MB, cloud pypdf gives exact page-by-page extraction
      setScanMode('cloud');
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError('');
    setStatusMsg('');
    setNoticeMsg('');
    setProgress(null);

    try {
      let res: DocumentAnalysis;

      if (scanMode === 'local_disk') {
        if (!localDiskPath.trim()) {
          throw new Error('Introduce la ruta local del archivo gigante en tu equipo (ej. C:\\Auditorias\\iphone_55k.pdf).');
        }
        const edge = await api.scanLocalPathWithLocalAgent(localAgentUrl, localDiskPath.trim());
        const ext = (edge.original_filename.split('.').pop() || 'pdf').toLowerCase();
        res = await api.registerEdgeAnalysis(auditId, {
          original_filename: edge.original_filename,
          file_format: ext,
          size_bytes: edge.size_bytes,
          sha256_hash: edge.sha256_hash,
          units_scanned: edge.units_scanned,
          unit_label: `${edge.unit_label} (disco local sin límite)`,
          relevant_hits_count: edge.relevant_hits_count,
          pii_redacted_count: edge.pii_redacted_count,
          processing_ms: edge.processing_ms,
          extracted_findings: edge.extracted_findings,
          user_focus: userFocus,
        });
      } else if (scanMode === 'browser_stream') {
        if (!file) throw new Error('Selecciona primero un archivo para analizar.');
        const clientRes = await scanGiantFileInBrowser(file, (p) => setProgress(p));
        if (clientRes.pdf_compressed_notice) {
          setNoticeMsg(clientRes.pdf_compressed_notice);
        }
        res = await api.registerEdgeAnalysis(auditId, {
          original_filename: clientRes.original_filename,
          file_format: clientRes.file_format,
          size_bytes: clientRes.size_bytes,
          sha256_hash: clientRes.sha256_hash,
          units_scanned: clientRes.units_scanned,
          unit_label: clientRes.unit_label,
          relevant_hits_count: clientRes.relevant_hits_count,
          pii_redacted_count: clientRes.pii_redacted_count,
          processing_ms: clientRes.processing_ms,
          extracted_findings: clientRes.extracted_findings,
          user_focus: userFocus,
        });
      } else {
        if (!file) throw new Error('Selecciona primero un archivo para analizar.');
        if (storageConfig?.mode === 'local_agent' && storageConfig.local_agent_url) {
          const edge = await api.scanMassiveWithLocalAgent(storageConfig.local_agent_url, file);
          const ext = (file.name.split('.').pop() || 'log').toLowerCase();
          res = await api.registerEdgeAnalysis(auditId, {
            original_filename: edge.original_filename,
            file_format: ext,
            size_bytes: edge.size_bytes,
            sha256_hash: edge.sha256_hash,
            units_scanned: edge.units_scanned,
            unit_label: edge.unit_label,
            relevant_hits_count: edge.relevant_hits_count,
            pii_redacted_count: edge.pii_redacted_count,
            processing_ms: edge.processing_ms,
            extracted_findings: edge.extracted_findings,
            user_focus: userFocus,
          });
        } else {
          res = await api.analyzeMassiveDocument(auditId, file, userFocus);
        }
      }

      setAnalyses((prev) => [res, ...prev]);
      setFile(null);
      setLocalDiskPath('');
      setUserFocus('');
      setProgress(null);
      setStatusMsg(
        `Procesado «${res.original_filename}»: ${res.units_scanned.toLocaleString()} ${res.unit_label} en ${(res.processing_ms / 1000).toFixed(2)} s (${res.relevant_hits_count} hallazgos, ${res.pii_redacted_count} PII anonimizados).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error analizando documento masivo');
    } finally {
      setRunning(false);
    }
  };

  const handleApply = async (analysisId: string) => {
    setApplyingId(analysisId);
    setError('');
    try {
      const res = await api.applyAnalysisToControls(analysisId);
      setStatusMsg(`Hallazgos aplicados a ${res.updated_controls} control(es): ${res.control_codes.join(', ')}`);
      await onApplied();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron aplicar los hallazgos');
    } finally {
      setApplyingId(null);
    }
  };

  const handleDelete = async (analysisId: string) => {
    try {
      await api.deleteAnalysis(analysisId);
      setAnalyses((prev) => prev.filter((a) => a.id !== analysisId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el análisis');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-cyan-400" />
              Nerdix · Analizador de Documentos Gigantes (+55.000 páginas / Multi-GB)
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl">
              Un volcado forense de iPhone de +55.000 páginas suele superar los 500 MB (2–10 GB). Por eso Urraka ofrece
              <strong> 3 motores de ingesta</strong>: Streaming en tu navegador (bloques de 4 MB, <strong>0 bytes subidos</strong>),
              Agente Local en disco (PDFs multi-GB sin límite) y subida directa a nube (PDFs ≤ 150 MB).
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono">
            Sin límite de 500 MB en Streaming / Local
          </span>
        </div>

        {/* 3 Ingestion Mode Cards */}
        <div className="grid md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setScanMode('browser_stream')}
            className={`p-3.5 rounded-xl border text-left transition ${
              scanMode === 'browser_stream'
                ? 'bg-emerald-500/15 border-emerald-400 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <Cpu className="w-4 h-4 text-emerald-400" />
              Streaming en Navegador (Multi-GB)
            </div>
            <p className="text-[11px] opacity-80 mt-1">
              Sin límite de 500 MB. Lee bloques de 4 MB en tu PC, redacta PII localmente y envía solo los hallazgos (~20 KB).
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('local_disk')}
            className={`p-3.5 rounded-xl border text-left transition ${
              scanMode === 'local_disk'
                ? 'bg-cyan-500/15 border-cyan-400 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <HardDrive className="w-4 h-4 text-cyan-400" />
              Agente Local en Disco (PDFs +55k págs.)
            </div>
            <p className="text-[11px] opacity-80 mt-1">
              Ideal para PDFs comprimidos de 1–20 GB: lee página a página directamente desde tu disco duro con Python nativo.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('cloud')}
            className={`p-3.5 rounded-xl border text-left transition ${
              scanMode === 'cloud'
                ? 'bg-violet-500/15 border-violet-400 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <UploadCloud className="w-4 h-4 text-violet-400" />
              Subida Directa Nube (≤ 150 MB)
            </div>
            <p className="text-[11px] opacity-80 mt-1">
              Descompresión PDF/DOCX completa en servidor con citas exactas de página (ej. informes hasta ~150 MB).
            </p>
          </button>
        </div>

        {!readOnly && (
          <form onSubmit={handleAnalyze} className="grid md:grid-cols-3 gap-4 pt-1">
            {scanMode === 'local_disk' ? (
              <div className="md:col-span-1 space-y-2.5 p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">URL de tu Agente Local</label>
                  <input
                    value={localAgentUrl}
                    onChange={(e) => setLocalAgentUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8787"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Ruta local del PDF/volcado gigante</label>
                  <input
                    value={localDiskPath}
                    onChange={(e) => setLocalDiskPath(e.target.value)}
                    placeholder="C:\Auditorias\iphone_55000_paginas.pdf"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <p className="text-[10px] text-slate-500">
                  Ejecuta <code>uvicorn agent:app --port 8787</code> en tu carpeta <code>local-agent</code>. El archivo no sale de tu PC.
                </p>
              </div>
            ) : (
              <label className="md:col-span-1 flex flex-col items-center justify-center p-4 rounded-xl bg-slate-950 border border-dashed border-slate-700 hover:border-cyan-400 cursor-pointer text-center transition">
                <UploadCloud className="w-6 h-6 text-cyan-400 mb-1.5" />
                <span className="text-xs font-semibold text-white truncate max-w-full">
                  {file ? `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)` : 'Seleccionar volcado / PDF gigante'}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">
                  {scanMode === 'browser_stream'
                    ? 'Lectura local en trozos de 4 MB (Multi-GB)'
                    : 'PDF / DOCX / TXT / LOG / CSV'}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".pdf,.txt,.log,.csv,.json,.xml,.html,.md,.docx"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                />
              </label>
            )}

            <div className="md:col-span-2 flex flex-col justify-between gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Enfoque específico para Nerdix (opcional)
                </label>
                <input
                  value={userFocus}
                  onChange={(e) => setUserFocus(e.target.value)}
                  placeholder="Ej. Detectar backups sin cifrar, jailbreak, CVEs críticas, datos personales expuestos en iPhone corporativo..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={(scanMode !== 'local_disk' && !file) || (scanMode === 'local_disk' && !localDiskPath.trim()) || running}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-xs transition"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {running
                  ? scanMode === 'browser_stream'
                    ? 'Escaneando localmente en bloques de 4 MB...'
                    : 'Escaneando y sintetizando con Nerdix...'
                  : scanMode === 'browser_stream'
                    ? 'Analizar en Streaming Local (0 bytes subidos)'
                    : scanMode === 'local_disk'
                      ? 'Analizar PDF/Volcado desde Disco Local (Sin límite GB)'
                      : 'Analizar documento en Nube con Nerdix'}
              </button>
            </div>
          </form>
        )}

        {/* Live Multi-GB Streaming Progress Bar */}
        {progress && (
          <div className="p-4 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-2">
            <div className="flex flex-wrap items-center justify-between text-xs">
              <span className="font-semibold text-cyan-300">
                Procesando en tu navegador (RAM constante 4 MB): {(progress.bytesRead / (1024 * 1024)).toFixed(1)} MB /{' '}
                {(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB ({progress.percent}%)
              </span>
              <span className="font-mono text-slate-300">
                {progress.unitsScanned.toLocaleString()} {progress.unitLabel} · {progress.findingsCount} hallazgos ·{' '}
                {progress.piiRedacted} PII redactados
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}

        {noticeMsg && (
          <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{noticeMsg}</span>
          </div>
        )}
        {statusMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
        )}
      </div>

      {/* Results list */}
      {analyses.map((an) => (
        <div key={an.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold text-white">{an.original_filename}</h3>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                SHA-256: {an.sha256_hash} · Motor IA: {an.provider_used}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!readOnly && an.mapped_controls.length > 0 && (
                <button
                  onClick={() => handleApply(an.id)}
                  disabled={applyingId === an.id}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition"
                >
                  {applyingId === an.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Aplicar hallazgos a {an.mapped_controls.length} controles
                </button>
              )}
              {!readOnly && (
                <button
                  onClick={() => handleDelete(an.id)}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-red-500/20 text-red-400"
                  title="Eliminar análisis"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Volumen escaneado</div>
              <div className="text-lg font-bold text-white">
                {an.units_scanned.toLocaleString()} <span className="text-xs font-normal text-slate-400">{an.unit_label}</span>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Hallazgos aislados</div>
              <div className="text-lg font-bold text-amber-300">{an.relevant_hits_count.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">PII / Secretos redactados</div>
              <div className="text-lg font-bold text-emerald-400">{an.pii_redacted_count.toLocaleString()}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Tiempo de proceso</div>
              <div className="text-lg font-bold text-cyan-300">{(an.processing_ms / 1000).toFixed(2)} s</div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
            <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">
              Síntesis Ejecutiva IA (incluida automáticamente en PDF/DOCX)
            </h4>
            <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">{an.ai_summary}</p>
          </div>

          {an.extracted_findings.length > 0 && (
            <div className="overflow-x-auto">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                Muestra de Hallazgos Relevantes con Cita Exacta (Anonimizados)
              </h4>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 pr-3">Severidad</th>
                    <th className="py-2 pr-3">Ubicación</th>
                    <th className="py-2 pr-3">Categoría</th>
                    <th className="py-2 pr-3">Controles</th>
                    <th className="py-2">Extracto anonimizado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {an.extracted_findings.slice(0, 15).map((f, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/40">
                      <td className="py-2 pr-3">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${SEV_STYLE[f.severity]}`}>
                          {f.severity}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-cyan-300 whitespace-nowrap">{f.location}</td>
                      <td className="py-2 pr-3 text-slate-200">{f.category}</td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-emerald-300">
                        {f.matched_control_codes.join(', ')}
                      </td>
                      <td className="py-2 text-slate-400 font-mono text-[11px] break-all">{f.snippet}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
