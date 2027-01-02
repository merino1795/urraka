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

const MATURITY_LABELS: Record<number, string> = {
  0: 'Inexistente',
  1: 'Inicial',
  2: 'Repetible',
  3: 'Definido',
  4: 'Gestionado',
  5: 'Optimizado',
};

export const ControlDrawer: React.FC<Props> = ({
  control,
  storageConfig,
  beginnerMode,
  readOnly,
  onClose,
  onUpdated,
}) => {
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
  const [uploadError, setUploadError] = useState('');
  const [error, setError] = useState('');

  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [integrityMap, setIntegrityMap] = useState<Record<string, boolean>>({});
  const [lastSyncedVersion, setLastSyncedVersion] = useState<string>(`${control.id}:${control.updated_at}`);

  useEffect(() => {
    const incomingVersion = `${control.id}:${control.updated_at}`;
    if (incomingVersion !== lastSyncedVersion) {
      setStatus(control.status);
      setMaturity(control.maturity_level);
      setResponsible(control.responsible);
      setFieldNotes(control.field_notes);
      setFindings(control.findings);
      setRecommendations(control.recommendations);
      setAiProviderMsg('');
      setUploadError('');
      setError('');
      setLastSyncedVersion(incomingVersion);
    }
  }, [control, lastSyncedVersion]);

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
    setUploadError('');
    setError('');
    try {
      const mode = storageConfig?.mode || 'saas_cloud';
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);

      if (mode === 'browser_local') {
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
      await onUpdated();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Archivo rechazado o error subiendo evidencia.');
    } finally {
      e.target.value = '';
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
    <div className="panel-elevated rounded-2xl p-5 space-y-5 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto animate-drawer-in">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-line-subtle pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-accent/10 border border-accent/30 text-accent font-mono text-xs font-semibold">
              {control.code}
            </span>
            <span className="text-[11px] text-slate-400 truncate">{control.domain}</span>
          </div>
          <h3 className="font-display text-base font-bold text-white leading-snug">{control.title}</h3>
          <p className="text-xs text-slate-400 leading-relaxed">{control.description}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors shrink-0"
          aria-label="Cerrar panel de control"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {beginnerMode && (
        <div className="p-3.5 rounded-xl bg-surface-2/80 border border-line-subtle border-l-2 border-l-accent text-xs text-slate-300 space-y-1.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-accent font-semibold">
            Guía rápida del control
          </div>
          <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-slate-300">
            <li>Solicita las evidencias indicadas en <strong>Evidencias esperadas</strong>.</li>
            <li>Súbelas a la <strong>Bóveda de Evidencias</strong> para sellar su firma SHA-256.</li>
            <li>Anota observaciones de campo y usa <strong>Redactar con Nerdix</strong> para estructurar el hallazgo.</li>
          </ol>
        </div>
      )}

      {/* Guidance box */}
      <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle text-xs space-y-2">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-accent block mb-0.5">
            Guía de auditoría
          </span>
          <span className="text-slate-300 leading-relaxed">{control.guidance}</span>
        </div>
        <div className="pt-2 border-t border-line-subtle">
          <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400 block mb-0.5">
            Evidencias esperadas
          </span>
          <span className="text-slate-300 leading-relaxed">{control.expected_evidence}</span>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">
          {error}
        </div>
      )}

      {/* Evaluation controls */}
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Estado de cumplimiento</label>
            <select
              disabled={readOnly}
              value={status}
              onChange={(e) => setStatus(e.target.value as ControlStatus)}
              className="field-input w-full px-3 py-2 rounded-xl text-xs"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Responsable asignado</label>
            <input
              disabled={readOnly}
              value={responsible}
              onChange={(e) => setResponsible(e.target.value)}
              placeholder="CISO / Sistemas"
              className="field-input w-full px-3 py-2 rounded-xl text-xs"
            />
          </div>
        </div>

        {/* Segmented CMMI Maturity Selector (0..5) */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-medium text-slate-300">Nivel de madurez (CMMI)</label>
            <span className="font-mono text-[11px] text-accent tabular-nums">
              {maturity}/5 · {MATURITY_LABELS[maturity] || ''}
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {[0, 1, 2, 3, 4, 5].map((lvl) => {
              const active = maturity === lvl;
              const filled = lvl <= maturity && maturity > 0;
              return (
                <button
                  key={lvl}
                  type="button"
                  disabled={readOnly}
                  onClick={() => setMaturity(lvl)}
                  className={`btn-tactile py-2 rounded-lg font-mono text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-accent/15 border-accent/60 text-white'
                      : filled
                        ? 'bg-surface-3 border-line text-slate-200'
                        : 'bg-canvas border-line-subtle text-slate-500 hover:border-line hover:text-slate-300'
                  }`}
                >
                  {lvl}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">
            Notas de campo (Web / App Android)
          </label>
          <textarea
            rows={2}
            disabled={readOnly}
            value={fieldNotes}
            onChange={(e) => setFieldNotes(e.target.value)}
            placeholder="Observaciones tomadas durante entrevistas o inspección técnica..."
            className="field-input w-full px-3 py-2 rounded-xl text-xs"
          />
        </div>
      </div>

      {/* AI Draft button */}
      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDraftAI}
            disabled={aiLoading}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-100 border-violet-500/30 hover:border-violet-400/50"
          >
            {aiLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-violet-300" />
            )}
            Redactar hallazgos con Nerdix
          </button>
          {aiProviderMsg && <span className="text-[10px] text-violet-300 font-mono">{aiProviderMsg}</span>}
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Hallazgos para el informe</label>
          <textarea
            rows={3}
            disabled={readOnly}
            value={findings}
            onChange={(e) => setFindings(e.target.value)}
            className="field-input w-full px-3 py-2 rounded-xl text-xs"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-300 mb-1.5">Recomendaciones / Plan de acción</label>
          <textarea
            rows={3}
            disabled={readOnly}
            value={recommendations}
            onChange={(e) => setRecommendations(e.target.value)}
            className="field-input w-full px-3 py-2 rounded-xl text-xs"
          />
        </div>
      </div>

      {!readOnly && (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="btn-primary w-full py-2.5 rounded-xl font-semibold text-xs"
        >
          {saving ? 'Guardando cambios...' : 'Guardar evaluación del control'}
        </button>
      )}

      {/* Evidence Vault */}
      <div className="border-t border-line-subtle pt-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Bóveda de Evidencias ({control.evidences.length})
          </h4>
          <span className="text-[10px] font-mono text-slate-500">
            {storageConfig?.mode || 'saas_cloud'} · SHA-256
          </span>
        </div>

        {uploadError && (
          <div className="p-3 rounded-xl bg-red-500/12 border border-red-500/35 border-l-2 border-l-red-400 text-red-200 text-xs flex items-start justify-between gap-2 animate-reveal-fade">
            <span className="leading-relaxed">{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError('')}
              className="p-0.5 text-red-300/80 hover:text-white shrink-0"
              aria-label="Cerrar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!readOnly && (
          <div className="p-3 rounded-xl bg-canvas border border-dashed border-line space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Título evidencia (opcional)"
                className="field-input px-2.5 py-1.5 rounded-lg text-xs"
              />
              <input
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                placeholder="Nota breve (opcional)"
                className="field-input px-2.5 py-1.5 rounded-lg text-xs"
              />
            </div>
            <label className="btn-secondary flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-medium text-accent cursor-pointer">
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              {uploading ? 'Validando y generando SHA-256...' : 'Subir imagen o documento (PNG, JPG, PDF, DOCX...)'}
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

        <div className="space-y-2">
          {control.evidences.map((ev) => (
            <div
              key={ev.id}
              className="interactive-row p-3 rounded-xl bg-canvas/85 border border-line-subtle space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {ev.file_kind === 'image' ? (
                    <ImageIcon className="w-4 h-4 text-accent shrink-0" />
                  ) : (
                    <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {ev.title || ev.original_filename}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {ev.original_filename} · {(ev.size_bytes / 1024).toFixed(1)} KB ·{' '}
                      <span className="font-mono text-slate-300">{ev.storage_backend}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleVerify(ev.id)}
                    title="Verificar integridad SHA-256"
                    className="p-1.5 rounded-lg bg-surface-2 hover:bg-emerald-500/15 text-emerald-400 transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload(ev)}
                    title="Descargar"
                    className="p-1.5 rounded-lg bg-surface-2 hover:bg-surface-3 text-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteEvidence(ev.id)}
                      title="Eliminar"
                      className="p-1.5 rounded-lg bg-surface-2 hover:bg-red-500/15 text-red-400 transition-colors"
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
                  className="w-full max-h-40 object-cover rounded-lg border border-line-subtle"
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
