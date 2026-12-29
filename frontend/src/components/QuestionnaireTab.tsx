import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Loader2,
  Save,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AuditControl, AuditGapAnalysis, AuditProject } from '../types';

type QAnswer = 'yes' | 'partial' | 'no' | 'na';

interface Props {
  audit: AuditProject;
  beginnerMode: boolean;
  readOnly: boolean;
  autoOpenModal?: boolean;
  onModalHandled?: () => void;
  onUpdated: () => Promise<void>;
  onJumpToControl: (controlId: string) => void;
}

function statusToAnswer(status: AuditControl['status']): QAnswer | '' {
  if (status === 'compliant') return 'yes';
  if (status === 'partial') return 'partial';
  if (status === 'non_compliant') return 'no';
  if (status === 'not_applicable') return 'na';
  return '';
}

export const QuestionnaireTab: React.FC<Props> = ({
  audit,
  beginnerMode,
  readOnly,
  autoOpenModal,
  onModalHandled,
  onUpdated,
  onJumpToControl,
}) => {
  const controls = audit.controls || [];
  const diagnosisRef = useRef<HTMLDivElement | null>(null);

  const [gapReport, setGapReport] = useState<AuditGapAnalysis | null>(null);
  const [loadingGaps, setLoadingGaps] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fwFilter, setFwFilter] = useState<string>('ALL');
  const [expandedFw, setExpandedFw] = useState<Record<string, boolean>>({});
  const [resultBanner, setResultBanner] = useState('');
  const [error, setError] = useState('');

  const [answers, setAnswers] = useState<Record<string, { answer: QAnswer | ''; notes: string }>>({});

  useEffect(() => {
    const initial: Record<string, { answer: QAnswer | ''; notes: string }> = {};
    for (const c of controls) {
      initial[c.id] = {
        answer: statusToAnswer(c.status),
        notes: c.field_notes || '',
      };
    }
    setAnswers(initial);
  }, [audit.id, controls.length]);

  useEffect(() => {
    if (autoOpenModal) {
      setModalOpen(true);
      onModalHandled?.();
    }
  }, [autoOpenModal, onModalHandled]);

  const loadGapAnalysis = async () => {
    setLoadingGaps(true);
    try {
      const res = await api.getGapAnalysis(audit.id);
      setGapReport(res);
      const autoExpand: Record<string, boolean> = {};
      for (const fw of res.by_framework) {
        autoExpand[fw.framework_code] = !fw.fully_compliant;
      }
      setExpandedFw(autoExpand);
    } catch {
      // ignore
    } finally {
      setLoadingGaps(false);
    }
  };

  useEffect(() => {
    loadGapAnalysis();
  }, [audit.id]);

  const frameworkTabs = useMemo(() => {
    return Array.from(new Set(controls.map((c) => c.framework_code || audit.framework_code)));
  }, [controls, audit.framework_code]);

  const visibleControls = useMemo(() => {
    if (fwFilter === 'ALL') return controls;
    return controls.filter((c) => (c.framework_code || audit.framework_code) === fwFilter);
  }, [controls, fwFilter, audit.framework_code]);

  const answeredCount = useMemo(
    () => Object.values(answers).filter((a) => a.answer !== '').length,
    [answers]
  );
  const progressPct = controls.length > 0 ? Math.round((answeredCount / controls.length) * 100) : 0;

  const handleSetAnswer = (controlId: string, ans: QAnswer) => {
    setAnswers((prev) => ({
      ...prev,
      [controlId]: { answer: ans, notes: prev[controlId]?.notes || '' },
    }));
  };

  const handleSetNotes = (controlId: string, notes: string) => {
    setAnswers((prev) => ({
      ...prev,
      [controlId]: { answer: prev[controlId]?.answer || '', notes },
    }));
  };

  const handleSaveAndAnalyze = async () => {
    const payload = Object.entries(answers)
      .filter(([, v]) => v.answer !== '')
      .map(([control_id, v]) => ({
        control_id,
        answer: v.answer as QAnswer,
        notes: v.notes,
      }));

    if (payload.length === 0) {
      setError('Responde al menos una pregunta del cuestionario antes de guardar y analizar.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const analysis = await api.submitQuestionnaire(audit.id, payload);
      setGapReport(analysis);
      const autoExpand: Record<string, boolean> = {};
      for (const fw of analysis.by_framework) {
        autoExpand[fw.framework_code] = !fw.fully_compliant;
      }
      setExpandedFw(autoExpand);
      await onUpdated();

      // Close modal automatically & highlight the fresh result!
      setModalOpen(false);
      setResultBanner(
        analysis.all_frameworks_compliant
          ? `¡Excelente! Cuestionario guardado (${payload.length} respuestas). Cumplimiento global: ${analysis.overall_compliance_rate}% — Todas las normativas están cubiertas.`
          : `Cuestionario evaluado (${payload.length} respuestas). Cumplimiento global: ${analysis.overall_compliance_rate}% — Se detectaron brechas en ${analysis.frameworks_incomplete} de ${analysis.frameworks_total} normativa(s). Revisa el desglose inferior.`
      );
      setTimeout(() => {
        diagnosisRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error guardando el cuestionario');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* PRIMARY CTA CARD TO OPEN GUIDED QUESTIONNAIRE MODAL */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-cyan-950/50 border border-cyan-500/30 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-cyan-400" />
            Cuestionario Guiado de Auditoría ({answeredCount}/{controls.length} respondidas)
          </h2>
          <p className="text-xs text-slate-300">
            Abre el cuestionario interactivo para evaluar tus controles paso a paso. Al pulsar{' '}
            <strong>«Guardar y ver resultado»</strong>, la ventana se cerrará automáticamente y verás justo aquí debajo
            qué normativas cumplen y cuáles tienen brechas.
          </p>
          <div className="pt-1 flex items-center gap-3">
            <div className="w-48 h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-cyan-400 transition-all" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="text-[11px] font-mono text-cyan-300">{progressPct}% contestado</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setError('');
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-extrabold text-xs shadow-lg shadow-cyan-500/20 transition"
        >
          <Sparkles className="w-4 h-4" />
          {answeredCount > 0 ? 'Continuar / Editar Cuestionario Guiado' : 'Abrir Cuestionario Guiado'}
        </button>
      </div>

      {/* FRESH RESULT BANNER AFTER SAVING QUESTIONNAIRE */}
      {resultBanner && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sm text-white">Resultado del Cuestionario Actualizado</div>
              <p className="mt-0.5 leading-relaxed">{resultBanner}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultBanner('')}
            className="text-emerald-300 hover:text-white font-bold px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* MULTI-FRAMEWORK GAP ANALYSIS DIAGNOSIS */}
      <div ref={diagnosisRef} className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
              Diagnóstico de Incumplimientos por Normativa
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Analiza todas las normativas seleccionadas en esta auditoría e indica exactamente cuáles no se cumplen por completo y por qué.
            </p>
          </div>
          {gapReport && (
            <span
              className={`px-3 py-1 rounded-full border text-xs font-bold ${
                gapReport.all_frameworks_compliant
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
              }`}
            >
              {gapReport.all_frameworks_compliant
                ? '✓ Todas las normativas cumplidas'
                : `⚠ ${gapReport.frameworks_incomplete} de ${gapReport.frameworks_total} normativa(s) incompletas`}
            </span>
          )}
        </div>

        {loadingGaps ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-4">
            <Loader2 className="w-4 h-4 animate-spin" /> Calculando brechas por normativa...
          </div>
        ) : (
          gapReport && (
            <div className="space-y-3">
              {gapReport.by_framework.map((fw) => {
                const isOpen = !!expandedFw[fw.framework_code];
                return (
                  <div
                    key={fw.framework_code}
                    className={`rounded-xl border overflow-hidden ${
                      fw.fully_compliant
                        ? 'bg-emerald-500/5 border-emerald-500/30'
                        : 'bg-slate-950/80 border-amber-500/30'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFw((prev) => ({ ...prev, [fw.framework_code]: !prev[fw.framework_code] }))
                      }
                      className="w-full p-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-slate-900/50 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-xs font-bold">
                            {fw.framework_code}
                          </span>
                          <span className="text-sm font-bold text-white">{fw.framework_name}</span>
                          {fw.fully_compliant ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Cumplida al 100%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[11px] font-semibold">
                              <AlertTriangle className="w-3 h-3" /> Incompleta ({fw.compliance_rate}%)
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300">{fw.summary_verdict}</p>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-400">
                        <span>{fw.gaps.length} brecha(s)</span>
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </button>

                    {isOpen && fw.gaps.length > 0 && (
                      <div className="border-t border-slate-800 p-4 space-y-2.5 bg-slate-950/60">
                        {fw.gaps.map((g) => (
                          <div
                            key={g.control_id}
                            className="p-3.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-cyan-300">{g.code}</span>
                                <span className="font-semibold text-white">{g.title}</span>
                                <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 text-[10px] font-bold uppercase">
                                  {g.status === 'non_compliant'
                                    ? 'No conforme'
                                    : g.status === 'partial'
                                      ? 'Parcial'
                                      : 'Pendiente'}
                                </span>
                                <span className="text-[10px] text-slate-400 uppercase">
                                  Criticidad: {g.criticality}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onJumpToControl(g.control_id)}
                                className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 underline"
                              >
                                Abrir control / subir evidencia →
                              </button>
                            </div>
                            <p className="text-amber-200/90">
                              <strong>Por qué no se cumple:</strong> {g.why_not_compliant}
                            </p>
                            <p className="text-slate-400">
                              <strong className="text-slate-300">Qué falta hacer:</strong> {g.action_required}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {/* === INTERACTIVE QUESTIONNAIRE MODAL === */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Sticky Modal Header */}
            <div className="p-5 border-b border-slate-800 bg-slate-900 space-y-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-cyan-400" />
                    Cuestionario Guiado · {audit.name}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Responde los controles que conozcas y pulsa <strong>Guardar y ver resultado</strong> para cerrar y ver el diagnóstico.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Cerrar sin guardar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-40 h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-cyan-400 transition-all" style={{ width: `${progressPct}%` }} />
                  </div>
                  <span className="text-xs font-mono text-cyan-300 font-semibold">
                    {answeredCount} / {controls.length} respondidas ({progressPct}%)
                  </span>
                </div>

                {frameworkTabs.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFwFilter('ALL')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                        fwFilter === 'ALL' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                    >
                      Todas ({controls.length})
                    </button>
                    {frameworkTabs.map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setFwFilter(code)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                          fwFilter === code ? 'bg-cyan-500 text-slate-950' : 'bg-slate-950 text-slate-400 hover:text-white'
                        }`}
                      >
                        {code} ({controls.filter((c) => (c.framework_code || audit.framework_code) === code).length})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {error && (
                <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{error}</div>
              )}
            </div>

            {/* Scrollable Questions Body */}
            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {visibleControls.map((ctrl, idx) => {
                const current = answers[ctrl.id] || { answer: '', notes: '' };
                return (
                  <div key={ctrl.id} className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-500">#{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono text-[11px] font-bold">
                          {ctrl.framework_code || audit.framework_code} · {ctrl.code}
                        </span>
                        <span className="text-xs text-slate-400">{ctrl.domain}</span>
                      </div>
                      <h3 className="text-sm font-bold text-white mt-1">
                        ¿Cumple la organización con «{ctrl.title}»?
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">{ctrl.description}</p>
                      {beginnerMode && (
                        <div className="mt-2 p-2.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-200 space-y-0.5">
                          <div><strong>Qué comprobar (Modo Novato):</strong> {ctrl.guidance}</div>
                          <div><strong>Prueba que pedirías después:</strong> {ctrl.expected_evidence}</div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { id: 'yes' as const, label: 'Sí, cumple', cls: 'border-emerald-400 bg-emerald-500/15 text-emerald-200' },
                        { id: 'partial' as const, label: 'Parcialmente', cls: 'border-amber-400 bg-amber-500/15 text-amber-200' },
                        { id: 'no' as const, label: 'No se cumple', cls: 'border-red-400 bg-red-500/15 text-red-200' },
                        { id: 'na' as const, label: 'No aplica', cls: 'border-slate-500 bg-slate-800 text-slate-200' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={readOnly}
                          onClick={() => handleSetAnswer(ctrl.id, opt.id)}
                          className={`py-2 px-3 rounded-lg border text-xs font-semibold transition ${
                            current.answer === opt.id
                              ? opt.cls
                              : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <input
                      disabled={readOnly}
                      value={current.notes}
                      onChange={(e) => handleSetNotes(ctrl.id, e.target.value)}
                      placeholder={`Detalle opcional (ej. qué tenéis implantado o qué falta · Evidencia típica: ${ctrl.expected_evidence.slice(0, 70)}...)`}
                      className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                );
              })}
            </div>

            {/* Sticky Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
              >
                Cerrar
              </button>
              {!readOnly && (
                <button
                  type="button"
                  onClick={handleSaveAndAnalyze}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 text-xs font-extrabold transition"
                >
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {saving ? 'Evaluando normativas...' : 'Guardar y ver resultado'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
