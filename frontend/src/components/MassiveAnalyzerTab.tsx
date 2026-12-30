import React, { useEffect, useRef, useState } from 'react';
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
  onAnalysisCountChange?: (count: number) => void;
}

type ScanMode = 'auto' | 'browser_stream' | 'local_disk';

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

const CLOUD_SAFE_LIMIT_BYTES = 150 * 1024 * 1024; // Files <= 150 MB use full PDF/DOCX/TXT server parser; > 150 MB use zero-upload browser stream

export const MassiveAnalyzerTab: React.FC<Props> = ({
  auditId,
  storageConfig,
  readOnly,
  onApplied,
  onAnalysisCountChange,
}) => {
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const [analyses, setAnalyses] = useState<DocumentAnalysis[]>([]);
  const [scanMode, setScanMode] = useState<ScanMode>('auto');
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
      onAnalysisCountChange?.(list.length);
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
    setError('');
    if (!picked) return;
    if (picked.size > CLOUD_SAFE_LIMIT_BYTES) {
      setScanMode('browser_stream');
      setNoticeMsg(
        `Archivo muy grande detectado (${(picked.size / (1024 * 1024)).toFixed(1)} MB). ` +
          'Se leerá en trozos de 4 MB directamente en tu ordenador (sin subir el archivo entero y sin límite de 500 MB).'
      );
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

      const useBrowserStream =
        scanMode === 'browser_stream' ||
        (scanMode === 'auto' && file !== null && file.size > CLOUD_SAFE_LIMIT_BYTES);

      if (scanMode === 'local_disk') {
        if (!localDiskPath.trim()) {
          throw new Error('Escribe la ruta del archivo en tu PC (ej. C:\\Auditorias\\iphone_55000_paginas.pdf).');
        }
        const edge = await api.scanLocalPathWithLocalAgent(localAgentUrl, localDiskPath.trim());
        const ext = (edge.original_filename.split('.').pop() || 'pdf').toLowerCase();
        res = await api.registerEdgeAnalysis(auditId, {
          original_filename: edge.original_filename,
          file_format: ext,
          size_bytes: edge.size_bytes,
          sha256_hash: edge.sha256_hash,
          units_scanned: edge.units_scanned,
          unit_label: `${edge.unit_label} (leído desde tu disco)`,
          relevant_hits_count: edge.relevant_hits_count,
          pii_redacted_count: edge.pii_redacted_count,
          processing_ms: edge.processing_ms,
          extracted_findings: edge.extracted_findings,
          user_focus: userFocus,
        });
      } else if (useBrowserStream) {
        if (!file) throw new Error('Selecciona primero un archivo para revisar.');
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
        if (!file) throw new Error('Selecciona primero un archivo para revisar.');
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

      const nextList = [res, ...analyses];
      setAnalyses(nextList);
      onAnalysisCountChange?.(nextList.length);
      setFile(null);
      setLocalDiskPath('');
      setUserFocus('');
      setProgress(null);
      setStatusMsg(
        `¡Análisis completado! Hemos revisado «${res.original_filename}» (${res.units_scanned.toLocaleString()} ${res.unit_label}): ` +
          `${res.relevant_hits_count} problema(s) de seguridad detectados y ${res.pii_redacted_count} dato(s) personal(es) ocultados automáticamente.`
      );
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error analizando el archivo');
    } finally {
      setRunning(false);
    }
  };

  const handleApply = async (analysisId: string) => {
    setApplyingId(analysisId);
    setError('');
    try {
      const res = await api.applyAnalysisToControls(analysisId);
      setStatusMsg(`Listo: hemos copiado los hallazgos a ${res.updated_controls} tarea(s) de tu auditoría (${res.control_codes.join(', ')}).`);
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
      const next = analyses.filter((a) => a.id !== analysisId);
      setAnalyses(next);
      onAnalysisCountChange?.(next.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el análisis');
    }
  };

  return (
    <div className="space-y-6">
      <div className="panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-accent" />
              Lector Inteligente de Archivos Grandes
            </h2>
            <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
              Sube cualquier informe técnico, PDF largo o archivo de registros. <strong className="text-slate-200">Nerdix</strong> lo lee completo,
              <strong className="text-slate-200"> busca fallos de seguridad</strong> indicando la página o línea exacta,{' '}
              <strong className="text-slate-200">oculta datos personales (DNI, correos, contraseñas)</strong> y te permite pasar los hallazgos a tu auditoría en 1 clic.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-mono text-[11px] font-semibold">
            STREAMING O(1) · +55.000 PÁGS.
          </span>
        </div>

        {/* Simple, crystal-clear mode chooser */}
        <div className="grid md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setScanMode('auto')}
            className={`btn-tactile p-3.5 rounded-xl border text-left transition-colors ${
              scanMode === 'auto'
                ? 'bg-accent/10 border-accent/50 text-white'
                : 'bg-canvas border-line-subtle text-slate-400 hover:border-line hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Sparkles className="w-4 h-4 text-accent" />
              Automático (Recomendado)
            </div>
            <p className="text-[11px] opacity-80 mt-1 leading-relaxed">
              Elige tu archivo y Urraka decide solo: lectura completa de PDFs/Word/TXT hasta 150 MB y lectura por trozos si es gigante.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('browser_stream')}
            className={`btn-tactile p-3.5 rounded-xl border text-left transition-colors ${
              scanMode === 'browser_stream'
                ? 'bg-emerald-500/10 border-emerald-500/45 text-white'
                : 'bg-canvas border-line-subtle text-slate-400 hover:border-line hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <Cpu className="w-4 h-4 text-emerald-400" />
              Sin Subir a Internet (Multi-GB)
            </div>
            <p className="text-[11px] opacity-80 mt-1 leading-relaxed">
              Para archivos de texto/logs enormes (1 GB – 10 GB): se lee en tu navegador en bloques de 4 MB sin subir el archivo.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('local_disk')}
            className={`btn-tactile p-3.5 rounded-xl border text-left transition-colors ${
              scanMode === 'local_disk'
                ? 'bg-violet-500/10 border-violet-500/45 text-white'
                : 'bg-canvas border-line-subtle text-slate-400 hover:border-line hover:text-slate-200'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold">
              <HardDrive className="w-4 h-4 text-violet-400" />
              Desde tu Disco Duro (+55.000 págs.)
            </div>
            <p className="text-[11px] opacity-80 mt-1 leading-relaxed">
              Para PDFs gigantes de varios GB (como volcados de iPhone): usa el programa local en tu PC sin ningún límite de tamaño.
            </p>
          </button>
        </div>

        {!readOnly && (
          <form onSubmit={handleAnalyze} className="grid md:grid-cols-3 gap-4 pt-1">
            {scanMode === 'local_disk' ? (
              <div className="md:col-span-1 space-y-2.5 p-4 rounded-xl bg-canvas border border-line-subtle">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Dirección del programa local</label>
                  <input
                    value={localAgentUrl}
                    onChange={(e) => setLocalAgentUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8787"
                    className="field-input w-full px-3 py-2 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Ruta del PDF gigante en tu ordenador</label>
                  <input
                    value={localDiskPath}
                    onChange={(e) => setLocalDiskPath(e.target.value)}
                    placeholder="C:\Auditorias\iphone_55000_paginas.pdf"
                    className="field-input w-full px-3 py-2 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            ) : (
              <label className="md:col-span-1 flex flex-col items-center justify-center p-4 rounded-xl bg-canvas border border-dashed border-line hover:border-accent/60 hover:bg-surface-2/40 cursor-pointer text-center transition-colors">
                <UploadCloud className="w-6 h-6 text-accent mb-1.5" />
                <span className="text-xs font-semibold text-white truncate max-w-full">
                  {file ? `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB)` : 'Haz clic para elegir tu archivo'}
                </span>
                <span className="text-[11px] text-slate-500 mt-0.5">
                  PDF, Word (.docx), TXT, LOG, CSV o JSON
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
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  ¿Quieres que Nerdix se fije en algo en concreto? (opcional)
                </label>
                <input
                  value={userFocus}
                  onChange={(e) => setUserFocus(e.target.value)}
                  placeholder="Ej. Busca contraseñas visibles, copias sin cifrar o fallos graves en el móvil..."
                  className="field-input w-full px-3.5 py-2.5 rounded-xl text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={(scanMode !== 'local_disk' && !file) || (scanMode === 'local_disk' && !localDiskPath.trim()) || running}
                className="btn-primary inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl disabled:opacity-50 font-semibold text-xs"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {running ? 'Leyendo el archivo y buscando fallos...' : 'Analizar archivo ahora con Nerdix'}
              </button>
            </div>
          </form>
        )}

        {progress && (
          <div className="p-4 rounded-xl bg-canvas border border-accent/30 space-y-2 animate-reveal-fade">
            <div className="flex flex-wrap items-center justify-between text-xs">
              <span className="font-semibold text-accent font-mono tabular-nums">
                Leyendo en local: {(progress.bytesRead / (1024 * 1024)).toFixed(1)} /{' '}
                {(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB ({progress.percent}%)
              </span>
              <span className="font-mono text-slate-300 tabular-nums">
                {progress.unitsScanned.toLocaleString()} {progress.unitLabel} · {progress.findingsCount} fallos ·{' '}
                {progress.piiRedacted} PII ocultados
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-2 overflow-hidden">
              <div className="h-full bg-accent transition-all duration-200" style={{ width: `${progress.percent}%` }} />
            </div>
          </div>
        )}

        {noticeMsg && (
          <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/30 border-l-2 border-l-amber-400 text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>{noticeMsg}</span>
          </div>
        )}
        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-100 text-xs flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">{error}</div>
        )}
      </div>

      {/* Results list */}
      <div ref={resultsRef} className="space-y-4">
        {analyses.length === 0 && (
          <div className="p-10 rounded-2xl bg-surface-1/50 border border-dashed border-line-subtle text-center text-xs text-slate-400">
            Todavía no has analizado ningún archivo en esta auditoría. Selecciona un PDF o archivo arriba y pulsa{' '}
            <strong className="text-slate-200">«Analizar archivo ahora con Nerdix»</strong> para ver aquí el resultado.
          </div>
        )}

        {analyses.map((an) => (
          <div key={an.id} className="panel rounded-2xl p-6 space-y-5 animate-reveal-up">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line-subtle pb-4">
              <div>
                <h3 className="font-display text-base font-bold text-white">{an.original_filename}</h3>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  SHA-256: {an.sha256_hash.slice(0, 20)}... · Motor: {an.provider_used}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!readOnly && an.mapped_controls.length > 0 && (
                  <button
                    onClick={() => handleApply(an.id)}
                    disabled={applyingId === an.id}
                    className="btn-accent inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold"
                  >
                    {applyingId === an.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    Pasar hallazgos a {an.mapped_controls.length} control(es)
                  </button>
                )}
                {!readOnly && (
                  <button
                    onClick={() => handleDelete(an.id)}
                    className="p-2 rounded-lg bg-surface-2 hover:bg-red-500/15 text-slate-400 hover:text-red-400 transition-colors"
                    title="Eliminar este resultado"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Contenido revisado</div>
                <div className="font-display text-lg font-bold text-white tabular-nums mt-1">
                  {an.units_scanned.toLocaleString()} <span className="text-xs font-normal text-slate-400">{an.unit_label}</span>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Hallazgos</div>
                <div className="font-display text-lg font-bold text-amber-300 tabular-nums mt-1">{an.relevant_hits_count.toLocaleString()}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">PII ocultados</div>
                <div className="font-display text-lg font-bold text-emerald-400 tabular-nums mt-1">{an.pii_redacted_count.toLocaleString()}</div>
              </div>
              <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Duración</div>
                <div className="font-display text-lg font-bold text-accent tabular-nums mt-1">{(an.processing_ms / 1000).toFixed(2)} s</div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-canvas border border-line-subtle">
              <h4 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent mb-2">
                Resumen de Nerdix (incluido en informes PDF/Word)
              </h4>
              <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">{an.ai_summary}</p>
            </div>

            {an.extracted_findings.length > 0 && (
              <div className="overflow-x-auto">
                <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-2.5 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  Hallazgos por ubicación (PII censurado)
                </h4>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line-subtle text-[10px] font-mono uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-3">Gravedad</th>
                      <th className="py-2 pr-3">Ubicación</th>
                      <th className="py-2 pr-3">Categoría</th>
                      <th className="py-2 pr-3">Controles</th>
                      <th className="py-2">Fragmento (anonimizado)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-subtle">
                    {an.extracted_findings.slice(0, 15).map((f, idx) => (
                      <tr key={idx} className="hover:bg-surface-2/60 transition-colors">
                        <td className="py-2.5 pr-3">
                          <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold uppercase ${SEV_STYLE[f.severity]}`}>
                            {SEV_LABEL[f.severity] || f.severity}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-accent whitespace-nowrap">{f.location}</td>
                        <td className="py-2.5 pr-3 text-slate-200">{f.category}</td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-emerald-300">
                          {f.matched_control_codes.join(', ')}
                        </td>
                        <td className="py-2.5 text-slate-400 font-mono text-[11px] break-all">{f.snippet}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
