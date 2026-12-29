import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, sha256File } from '../api';
import type { AuditControl, ControlStatus, Evidence, TenantStorageConfig } from '../types';

interface Props {
  control: AuditControl;
  storageConfig: TenantStorageConfig | null;
  beginnerMode: boolean;
  readOnly: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

const STATUS_OPTIONS: { value: ControlStatus; label: string }[] = [
  { value: 'pending', label: 'Pendiente' },
  { value: 'compliant', label: 'Conforme' },
  { value: 'partial', label: 'Cumplimiento parcial' },
  { value: 'non_compliant', label: 'No conforme' },
  { value: 'not_applicable', label: 'No aplica' },
];

export const ControlDrawer: React.FC<Props> = ({ control, storageConfig, beginnerMode, readOnly, onClose, onUpdated }) => {
  const [status, setStatus] = useState<ControlStatus>(control.status);
  const [maturity, setMaturity] = useState<number>(control.maturity_level);
  const [responsible, setResponsible] = useState(control.responsible);
  const [fieldNotes, setFieldNotes] = useState(control.field_notes);
  const [findings, setFindings] = useState(control.findings);
  const [recommendations, setRecommendations] = useState(control.recommendations);

  const [saving, setSaving] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProviderMsg, setAiProviderMsg] = useState('');

  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [integrityMap, setIntegrityMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setStatus(control.status);
    setMaturity(control.maturity_level);
    setResponsible(control.responsible);
    setFieldNotes(control.field_notes);
    setFindings(control.findings);
    setRecommendations(control.recommendations);
    setAiProviderMsg('');
    setError('');
  }, [control]);

  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    const loadPreviews = async () => {
      const next: Record<string, string> = {};
      for (const ev of control.evidences) {
        if (ev.file_kind === 'image' && ev.storage_backend !== 'browser_local' && ev.storage_backend !== 'local_agent') {
          try {
            const blob = await api.fetchEvidenceBlob(ev.id, true);
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            next[ev.id] = url;
          } catch {
            // skip
          }
        }
      }
      if (active) setPreviews(next);
    };

    loadPreviews();
    return () => {
      active = false;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [control.evidences]);

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      await api.updateControl(control.id, {
        status,
        maturity_level: maturity,
        responsible,
        field_notes: fieldNotes,
        findings,
        recommendations,
      });
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando control');
    } finally {
      setSaving(false);
    }
  };

  const handleDraftAI = async () => {
    setAiLoading(true);
    setError('');
    try {
      const draft = await api.draftControlAI(control.id, fieldNotes);
      setFindings(draft.findings);
      setRecommendations(draft.recommendations);
      setStatus(draft.suggested_status);
      setMaturity(draft.suggested_maturity);
      setAiProviderMsg(`Redactado con ${draft.provider_used}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error generando borrador IA');
    } finally {
      setAiLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const mode = storageConfig?.mode || 'saas_cloud';
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);

      if (mode === 'browser_local') {
        // Zero-Leakage: compute SHA-256 in browser; 0 bytes leave the user's PC!
        const hash = await sha256File(file);
        await api.registerExternalEvidence(control.id, {
          storage_backend: 'browser_local',
          external_ref: `local-pc://${file.name}`,
          original_filename: file.name,
          mime_type: file.type || 'application/octet-stream',
          file_kind: isImg ? 'image' : 'document',
          size_bytes: Math.max(1, file.size),
          sha256_hash: hash,
          title: uploadTitle || file.name,
          notes: uploadNotes || 'Conservado 100% en el equipo local del auditor (0 bytes en nube).',
          source: 'web',
        });
      } else if (mode === 'local_agent' && storageConfig?.local_agent_url) {
        // Zero-Leakage: upload binary directly to user's own PC/server Local Agent!
        const localRec = await api.uploadToLocalAgent(
          storageConfig.local_agent_url,
          file,
          control.code,
          uploadTitle || file.name
        );
        await api.registerExternalEvidence(control.id, {
          storage_backend: 'local_agent',
          external_ref: localRec.local_file_id,
          original_filename: localRec.original_filename,
          mime_type: localRec.mime_type,
          file_kind: localRec.file_kind,
          size_bytes: localRec.size_bytes,
          sha256_hash: localRec.sha256_hash,
          title: uploadTitle || localRec.original_filename,
          notes: uploadNotes || `Almacenado en Agente Local (${storageConfig.local_agent_url}).`,
          source: 'web',
        });
      } else {
        await api.uploadEvidence(control.id, file, uploadTitle || file.name, uploadNotes);
      }
      setUploadTitle('');
      setUploadNotes('');
      e.target.value = '';
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error subiendo evidencia');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (ev: Evidence) => {
    try {
      const blob = await api.fetchEvidenceBlob(ev.id, false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = ev.original_filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error descargando archivo');
    }
  };

  const handleVerify = async (evId: string) => {
    try {
      const res = await api.verifyEvidence(evId);
      setIntegrityMap((prev) => ({ ...prev, [evId]: res.intact }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error verificando SHA-256');
    }
  };

  const handleDeleteEvidence = async (evId: string) => {
    try {
      await api.deleteEvidence(evId);
      await onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error eliminando evidencia');
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 sticky top-4 max-h-[85vh] overflow-y-auto">
      <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-xs font-bold">
              {control.code}
            </span>
            <span className="text-xs text-slate-400">{control.domain}</span>
          </div>
          <h3 className="text-base font-bold text-white mt-1">{control.title}</h3>
          <p className="text-xs text-slate-400 mt-1">{control.description}</p>
        </div>
        <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      {beginnerMode && (
        <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-100 space-y-1">
          <div className="font-bold text-cyan-300">Consejo Modo Novato · ¿Cómo auditar este control?</div>
          <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-cyan-100/90">
            <li>Pide al responsable del sistema los documentos o capturas indicados en <strong>Evidencias esperadas</strong>.</li>
            <li>Súbelos abajo en la <strong>Bóveda de Evidencias</strong> (Urraka calcula su firma SHA-256).</li>
            <li>Escribe una nota breve en <em>Notas de campo</em> y pulsa <strong>Redactar con Nerdix</strong> para generar el texto formal del informe.</li>
          </ol>
        </div>
      )}

      <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs space-y-1.5">
        <div>
          <span className="font-semibold text-cyan-300">Guía de auditoría:</span>{' '}
          <span className="text-slate-300">{control.guidance}</span>
        </div>
        <div>
          <span className="font-semibold text-emerald-300">Evidencias esperadas:</span>{' '}
          <span className="text-slate-300">{control.expected_evidence}</span>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
      )}

      {/* Evaluation controls */}
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Estado de cumplimiento</label>
          <select
            disabled={readOnly}
            value={status}
            onChange={(e) => setStatus(e.target.value as ControlStatus)}
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">Nivel de madurez: {maturity}/5</label>
          <input
            type="range"
            min={0}
            max={5}
            disabled={readOnly}
            value={maturity}
            onChange={(e) => setMaturity(Number(e.target.value))}
            className="w-full accent-cyan-400 mt-2"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-400 mb-1">Responsable asignado</label>
          <input
            disabled={readOnly}
            value={responsible}
            onChange={(e) => setResponsible(e.target.value)}
            placeholder="Ej. CISO / Responsable de Sistemas"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs text-slate-400 mb-1">Notas de campo (Web / App móvil Android)</label>
          <textarea
            rows={2}
            disabled={readOnly}
            value={fieldNotes}
            onChange={(e) => setFieldNotes(e.target.value)}
            placeholder="Observaciones tomadas durante entrevistas o inspección física..."
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
        </div>
      </div>

      {/* AI Draft button */}
      {!readOnly && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDraftAI}
            disabled={aiLoading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-semibold transition"
          >
            {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Redactar hallazgos y recomendaciones con Nerdix
          </button>
          {aiProviderMsg && <span className="text-[11px] text-violet-300 font-mono">{aiProviderMsg}</span>}
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Hallazgos para el informe</label>
          <textarea
            rows={3}
            disabled={readOnly}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Recomendaciones / Plan de acción</label>
          <textarea
            rows={3}
            disabled={readOnly}
            value={recommendations}
            onChange={(e) => setRecommendations(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
        </div>
      </div>

      {!readOnly && (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs transition"
        >
          {saving ? 'Guardando...' : 'Guardar evaluación del control'}
        </button>
      )}

      {/* Evidence Vault */}
      <div className="border-t border-slate-800 pt-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Bóveda de Evidencias ({control.evidences.length})
          </h4>
          <span className="text-[11px] text-slate-500">
            Destino: <strong className="text-cyan-300">{storageConfig?.mode || 'saas_cloud'}</strong> · SHA-256
          </span>
        </div>

        {!readOnly && (
          <div className="p-3 rounded-xl bg-slate-950/80 border border-dashed border-slate-700 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Título evidencia (opcional)"
                className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-white"
              />
              <input
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                placeholder="Nota breve (opcional)"
                className="px-2.5 py-1.5 rounded bg-slate-900 border border-slate-700 text-xs text-white"
              />
            </div>
            <label className="flex items-center justify-center gap-2 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300 cursor-pointer transition">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              {uploading ? 'Validando y cifrando hash...' : 'Subir imagen o documento (PNG, JPG, PDF, DOCX, XLSX...)'}
              <input
                type="file"
                className="hidden"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.txt,.csv,.md,.json"
                onChange={handleFileUpload}
                disabled={uploading}
              />
            </label>
          </div>
        )}

        <div className="space-y-2.5">
          {control.evidences.map((ev) => (
            <div key={ev.id} className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {ev.file_kind === 'image' ? (
                    <ImageIcon className="w-4 h-4 text-cyan-400 shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{ev.title || ev.original_filename}</div>
                    <div className="text-[11px] text-slate-400">
                      {ev.original_filename} · {(ev.size_bytes / 1024).toFixed(1)} KB ·{' '}
                      <span className="text-cyan-300">{ev.storage_backend}</span> · origen: {ev.source}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleVerify(ev.id)}
                    title="Verificar integridad SHA-256"
                    className="p-1.5 rounded bg-slate-800 hover:bg-emerald-500/20 text-emerald-400"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDownload(ev)}
                    title="Descargar"
                    className="p-1.5 rounded bg-slate-800 hover:bg-cyan-500/20 text-cyan-300"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {!readOnly && (
                    <button
                      onClick={() => handleDeleteEvidence(ev.id)}
                      title="Eliminar"
                      className="p-1.5 rounded bg-slate-800 hover:bg-red-500/20 text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {previews[ev.id] && (
                <img
                  src={previews[ev.id]}
                  alt={ev.title}
                  className="w-full max-h-40 object-cover rounded-lg border border-slate-800"
                />
              )}

              <div className="text-[10px] font-mono text-slate-500 break-all">
                SHA-256: {ev.sha256_hash}
                {integrityMap[ev.id] !== undefined && (
                  <span className={`ml-2 font-bold ${integrityMap[ev.id] ? 'text-emerald-400' : 'text-red-400'}`}>
                    {integrityMap[ev.id] ? '✓ ÍNTEGRO' : '✗ ALTERADO'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
