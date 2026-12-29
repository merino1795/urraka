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
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <FileSearch className="w-5 h-5 text-cyan-400" />
              Lector Inteligente de Archivos Grandes (PDFs de miles de páginas, Informes y Registros)
            </h2>
            <p className="text-xs text-slate-300 mt-1 max-w-3xl">
              Sube cualquier informe técnico, PDF largo o archivo de registros. <strong>Nerdix</strong> lo lee completo,
              <strong> busca fallos de seguridad</strong> indicando la página o línea exacta,{' '}
              <strong>oculta datos personales (DNI, correos, contraseñas)</strong> y te permite pasar los hallazgos a tu auditoría en 1 clic.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            Soporta archivos normales y gigantes (+55.000 págs.)
          </span>
        </div>

        {/* Simple, crystal-clear mode chooser */}
        <div className="grid md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setScanMode('auto')}
            className={`p-3.5 rounded-xl border text-left transition ${
              scanMode === 'auto'
                ? 'bg-cyan-500/15 border-cyan-400 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              Automático (Recomendado)
            </div>
            <p className="text-[11px] opacity-85 mt-1">
              Elige tu archivo y Urraka decide solo: lectura completa de PDFs/Word/TXT hasta 150 MB y lectura por trozos si es gigante.
            </p>
          </button>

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
              Sin Subir a Internet (Archivos Multi-GB)
            </div>
            <p className="text-[11px] opacity-85 mt-1">
              Para archivos de texto/logs enormes (1 GB – 10 GB): se lee en tu navegador en bloques de 4 MB sin subir el archivo.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScanMode('local_disk')}
            className={`p-3.5 rounded-xl border text-left transition ${
              scanMode === 'local_disk'
                ? 'bg-violet-500/15 border-violet-400 text-white'
                : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-600'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold">
              <HardDrive className="w-4 h-4 text-violet-400" />
              Desde tu Disco Duro (PDFs +55.000 págs.)
            </div>
            <p className="text-[11px] opacity-85 mt-1">
              Para PDFs gigantes de varios GB (como volcados de iPhone): usa el programa local en tu PC sin ningún límite de tamaño.
            </p>
          </button>
        </div>

        {!readOnly && (
          <form onSubmit={handleAnalyze} className="grid md:grid-cols-3 gap-4 pt-1">
            {scanMode === 'local_disk' ? (
              <div className="md:col-span-1 space-y-2.5 p-4 rounded-xl bg-slate-950 border border-slate-800">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Dirección del programa local</label>
                  <input
                    value={localAgentUrl}
                    onChange={(e) => setLocalAgentUrl(e.target.value)}
                    placeholder="http://127.0.0.1:8787"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Ruta del PDF gigante en tu ordenador</label>
                  <input
                    value={localDiskPath}
                    onChange={(e) => setLocalDiskPath(e.target.value)}
                    placeholder="C:\Auditorias\iphone_55000_paginas.pdf"
                    className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono"
                  />
                </div>
              </div>
            ) : (
              <label className="md:col-span-1 flex flex-col items-center justify-center p-4 rounded-xl bg-slate-950 border border-dashed border-slate-700 hover:border-cyan-400 cursor-pointer text-center transition">
                <UploadCloud className="w-6 h-6 text-cyan-400 mb-1.5" />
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
                <label className="block text-xs text-slate-300 mb-1">
                  ¿Quieres que Nerdix se fije en algo en concreto? (opcional)
                </label>
                <input
                  value={userFocus}
                  onChange={(e) => setUserFocus(e.target.value)}
                  placeholder="Ej. Busca contraseñas visibles, copias sin cifrar o fallos graves en el móvil..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                disabled={(scanMode !== 'local_disk' && !file) || (scanMode === 'local_disk' && !localDiskPath.trim()) || running}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs transition"
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {running ? 'Leyendo el archivo y buscando fallos...' : 'Analizar archivo ahora con Nerdix'}
              </button>
            </div>
          </form>
        )}

        {progress && (
          <div className="p-4 rounded-xl bg-slate-950 border border-cyan-500/30 space-y-2">
            <div className="flex flex-wrap items-center justify-between text-xs">
              <span className="font-semibold text-cyan-300">
                Leyendo en tu ordenador: {(progress.bytesRead / (1024 * 1024)).toFixed(1)} MB de{' '}
                {(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB ({progress.percent}%)
              </span>
              <span className="font-mono text-slate-300">
                {progress.unitsScanned.toLocaleString()} {progress.unitLabel} · {progress.findingsCount} fallos ·{' '}
                {progress.piiRedacted} datos ocultados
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
          <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-xs flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
        )}
      </div>

      {/* Results list */}
      <div ref={resultsRef} className="space-y-5">
        {analyses.length === 0 && (
          <div className="p-8 rounded-2xl bg-slate-900/50 border border-dashed border-slate-800 text-center text-xs text-slate-400">
            Todavía no has analizado ningún archivo en esta auditoría. Selecciona un PDF o archivo arriba y pulsa{' '}
            <strong className="text-slate-200">«Analizar archivo ahora con Nerdix»</strong> para ver aquí el resultado.
          </div>
        )}

        {analyses.map((an) => (
          <div key={an.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold text-white">{an.original_filename}</h3>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  Huella SHA-256: {an.sha256_hash.slice(0, 20)}... · Asistente: {an.provider_used}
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
                    Pasar hallazgos a {an.mapped_controls.length} tarea(s)
                  </button>
                )}
                {!readOnly && (
                  <button
                    onClick={() => handleDelete(an.id)}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-red-500/20 text-red-400"
                    title="Eliminar este resultado"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Contenido revisado</div>
                <div className="text-lg font-bold text-white">
                  {an.units_scanned.toLocaleString()} <span className="text-xs font-normal text-slate-400">{an.unit_label}</span>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Problemas detectados</div>
                <div className="text-lg font-bold text-amber-300">{an.relevant_hits_count.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Datos personales ocultados</div>
                <div className="text-lg font-bold text-emerald-400">{an.pii_redacted_count.toLocaleString()}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[11px] text-slate-400">Tiempo</div>
                <div className="text-lg font-bold text-cyan-300">{(an.processing_ms / 1000).toFixed(2)} s</div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800">
              <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">
                Resumen de Nerdix (se incluirá automáticamente en tu informe PDF/Word)
              </h4>
              <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">{an.ai_summary}</p>
            </div>

            {an.extracted_findings.length > 0 && (
              <div className="overflow-x-auto">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  Fallos encontrados con su página o línea exacta (datos personales censurados)
                </h4>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2 pr-3">Gravedad</th>
                      <th className="py-2 pr-3">Dónde está</th>
                      <th className="py-2 pr-3">Tipo de problema</th>
                      <th className="py-2 pr-3">Normas afectadas</th>
                      <th className="py-2">Texto encontrado (anonimizado)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {an.extracted_findings.slice(0, 15).map((f, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/40">
                        <td className="py-2 pr-3">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${SEV_STYLE[f.severity]}`}>
                            {SEV_LABEL[f.severity] || f.severity}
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
    </div>
  );
};
