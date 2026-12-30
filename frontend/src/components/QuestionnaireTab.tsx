import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Info,
  Loader2,
  MessageSquarePlus,
  Save,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  aggregateControlAnswers,
  buildControlNotes,
  extractCustomControlNote,
  getSimpleQuestionsForControl,
  type QAnswer,
  type SimpleQuestionDef,
} from '../data/simpleQuestions';
import type { AuditControl, AuditGapAnalysis, AuditProject } from '../types';

interface Props {
  audit: AuditProject;
  beginnerMode: boolean;
  readOnly: boolean;
  autoOpenModal?: boolean;
  onModalHandled?: () => void;
  onUpdated: () => Promise<void>;
  onJumpToControl: (controlId: string) => void;
}

interface FlattenedQuestion {
  key: string; // `${control.id}::${q.id}`
  control: AuditControl;
  frameworkCode: string;
  question: SimpleQuestionDef;
  isFirstOfControl: boolean;
}

function statusToAnswer(status: AuditControl['status']): QAnswer | '' {
  if (status === 'compliant') return 'yes';
  if (status === 'partial') return 'partial';
  if (status === 'non_compliant') return 'no';
  if (status === 'not_applicable') return 'na';
  return '';
}

function storageKey(auditId: string) {
  return `urraka_simple_q_v1_${auditId}`;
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
  const [onlyUnanswered, setOnlyUnanswered] = useState(false);
  const [expandedFw, setExpandedFw] = useState<Record<string, boolean>>({});
  const [expandedDetailKey, setExpandedDetailKey] = useState<Record<string, boolean>>({});
  const [resultBanner, setResultBanner] = useState('');
  const [error, setError] = useState('');

  // Granular simple-question answers keyed by `${control.id}::${q.id}`
  const [subAnswers, setSubAnswers] = useState<Record<string, QAnswer | ''>>({});
  // Optional user note per control
  const [controlNotes, setControlNotes] = useState<Record<string, string>>({});

  // Build flat list of plain-Spanish questions from all audit controls
  const allQuestions = useMemo<FlattenedQuestion[]>(() => {
    const list: FlattenedQuestion[] = [];
    for (const ctrl of controls) {
      const fw = ctrl.framework_code || audit.framework_code;
      const simpleQs = getSimpleQuestionsForControl(ctrl);
      simpleQs.forEach((q, idx) => {
        list.push({
          key: `${ctrl.id}::${q.id}`,
          control: ctrl,
          frameworkCode: fw,
          question: q,
          isFirstOfControl: idx === 0,
        });
      });
    }
    return list;
  }, [controls, audit.framework_code]);

  // Hydrate granular answers from localStorage or fall back to each control's saved status
  useEffect(() => {
    let stored: Record<string, QAnswer | ''> = {};
    try {
      const raw = localStorage.getItem(storageKey(audit.id));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') stored = parsed;
      }
    } catch {
      // ignore storage errors
    }

    const nextAnswers: Record<string, QAnswer | ''> = {};
    const nextNotes: Record<string, string> = {};

    for (const ctrl of controls) {
      nextNotes[ctrl.id] = extractCustomControlNote(ctrl.field_notes || '');
      const fallback = statusToAnswer(ctrl.status);
      const simpleQs = getSimpleQuestionsForControl(ctrl);
      for (const q of simpleQs) {
        const k = `${ctrl.id}::${q.id}`;
        const savedVal = stored[k];
        if (savedVal === 'yes' || savedVal === 'partial' || savedVal === 'no' || savedVal === 'na') {
          nextAnswers[k] = savedVal;
        } else {
          nextAnswers[k] = fallback;
        }
      }
    }
    setSubAnswers(nextAnswers);
    setControlNotes(nextNotes);
  }, [audit.id, controls.length]);

  useEffect(() => {
    if (autoOpenModal) {
      setModalOpen(true);
      onModalHandled?.();
    }
  }, [autoOpenModal, onModalHandled]);

  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [modalOpen]);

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

  const visibleQuestions = useMemo(() => {
    return allQuestions.filter((item) => {
      if (fwFilter !== 'ALL' && item.frameworkCode !== fwFilter) return false;
      if (onlyUnanswered && subAnswers[item.key]) return false;
      return true;
    });
  }, [allQuestions, fwFilter, onlyUnanswered, subAnswers]);

  const answeredQuestionsCount = useMemo(
    () => allQuestions.filter((item) => Boolean(subAnswers[item.key])).length,
    [allQuestions, subAnswers]
  );

  const answeredControlsCount = useMemo(() => {
    let count = 0;
    for (const ctrl of controls) {
      const qs = getSimpleQuestionsForControl(ctrl);
      const agg = aggregateControlAnswers(qs.map((q) => subAnswers[`${ctrl.id}::${q.id}`] || ''));
      if (agg !== '') count += 1;
    }
    return count;
  }, [controls, subAnswers]);

  const progressPct =
    allQuestions.length > 0 ? Math.round((answeredQuestionsCount / allQuestions.length) * 100) : 0;

  const handleSetSubAnswer = (key: string, ans: QAnswer) => {
    setSubAnswers((prev) => {
      const next = { ...prev, [key]: ans };
      try {
        localStorage.setItem(storageKey(audit.id), JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const handleSetControlNote = (controlId: string, note: string) => {
    setControlNotes((prev) => ({ ...prev, [controlId]: note }));
  };

  const handleSaveAndAnalyze = async () => {
    const payload: { control_id: string; answer: QAnswer; notes: string }[] = [];

    for (const ctrl of controls) {
      const simpleQs = getSimpleQuestionsForControl(ctrl);
      const byQId: Record<string, QAnswer | ''> = {};
      const list: (QAnswer | '')[] = [];
      for (const q of simpleQs) {
        const val = subAnswers[`${ctrl.id}::${q.id}`] || '';
        byQId[q.id] = val;
        list.push(val);
      }
      const aggregated = aggregateControlAnswers(list);
      if (aggregated !== '') {
        payload.push({
          control_id: ctrl.id,
          answer: aggregated,
          notes: buildControlNotes(simpleQs, byQId, controlNotes[ctrl.id] || ''),
        });
      }
    }

    if (payload.length === 0) {
      setError('Responde al menos una pregunta sencilla antes de guardar y analizar.');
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

      setModalOpen(false);
      setResultBanner(
        analysis.all_frameworks_compliant
          ? `¡Excelente! Test guardado (${answeredQuestionsCount} preguntas → ${payload.length} controles evaluados). Cumplimiento global: ${analysis.overall_compliance_rate}% — Todas las normativas están cubiertas.`
          : `Test evaluado (${answeredQuestionsCount} preguntas → ${payload.length} controles). Cumplimiento global: ${analysis.overall_compliance_rate}% — Detectamos brechas en ${analysis.frameworks_incomplete} de ${analysis.frameworks_total} normativa(s). Revisa el desglose inferior.`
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
      <div className="panel rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 border-l-2 border-l-accent">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-lg font-bold text-white flex flex-wrap items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-accent" />
            Test Rápido de Cumplimiento
            <span className="px-2 py-0.5 rounded bg-surface-2 border border-line-subtle font-mono text-xs text-slate-300 tabular-nums">
              {answeredQuestionsCount}/{allQuestions.length} preguntas
            </span>
            <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle font-mono text-[11px] text-slate-400 tabular-nums">
              {answeredControlsCount}/{controls.length} controles
            </span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Preguntas claras del día a día, sin tecnicismos legales. Hemos dividido cada requisito normativo en comprobaciones cortas y fáciles de responder; Urraka calcula automáticamente tus controles y brechas al pulsar{' '}
            <strong>«Guardar y ver resultado»</strong>.
          </p>
          <div className="pt-1.5 flex items-center gap-3">
            <div className="w-48 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div className="h-full bg-accent transition-all duration-700 ease-spring" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="text-[11px] font-mono text-slate-300 tabular-nums">{progressPct}% contestado</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setError('');
            setModalOpen(true);
          }}
          className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-xs"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {answeredQuestionsCount > 0 ? 'Continuar / Editar Test Rápido' : 'Abrir Test Rápido'}
        </button>
      </div>

      {/* FRESH RESULT BANNER AFTER SAVING QUESTIONNAIRE */}
      {resultBanner && (
        <div className="panel rounded-2xl p-4 border-l-2 border-l-emerald-400 text-slate-200 text-xs flex items-start justify-between gap-3 animate-reveal-fade">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-display font-bold text-sm text-white">Resultado del Test Rápido Actualizado</div>
              <p className="mt-0.5 leading-relaxed text-slate-300">{resultBanner}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultBanner('')}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-surface-2 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MULTI-FRAMEWORK GAP ANALYSIS DIAGNOSIS */}
      <div ref={diagnosisRef} className="panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              Diagnóstico de brechas por normativa
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Resumen claro de cada norma que elegiste: qué puntos tienes bien, cuáles faltan y qué tienes que hacer para arreglarlos.
            </p>
          </div>
          {gapReport && (
            <span
              className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold ${
                gapReport.all_frameworks_compliant
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
              }`}
            >
              {gapReport.all_frameworks_compliant
                ? '✓ Todas las normativas cumplidas'
                : `${gapReport.frameworks_incomplete} de ${gapReport.frameworks_total} incompleta(s)`}
            </span>
          )}
        </div>

        {loadingGaps ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-4 font-mono">
            <Loader2 className="w-4 h-4 animate-spin text-accent" /> Calculando brechas por normativa...
          </div>
        ) : (
          gapReport && (
            <div className="space-y-2.5 stagger-list">
              {gapReport.by_framework.map((fw) => {
                const isOpen = !!expandedFw[fw.framework_code];
                return (
                  <div
                    key={fw.framework_code}
                    className={`rounded-xl border overflow-hidden transition-colors ${
                      fw.fully_compliant
                        ? 'bg-emerald-500/[0.04] border-emerald-500/25'
                        : 'bg-canvas/75 border-line-subtle'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFw((prev) => ({ ...prev, [fw.framework_code]: !prev[fw.framework_code] }))
                      }
                      className="w-full p-4 flex flex-wrap items-center justify-between gap-3 text-left hover:bg-surface-2/60 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-accent/10 border border-accent/25 text-accent font-mono text-xs font-semibold">
                            {fw.framework_code}
                          </span>
                          <span className="text-sm font-semibold text-white">{fw.framework_name}</span>
                          {fw.fully_compliant ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium">
                              <CheckCircle2 className="w-3 h-3" /> 100%
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-500/12 border border-red-500/25 text-red-300 text-[11px] font-mono font-medium tabular-nums">
                              <AlertTriangle className="w-3 h-3" /> {fw.compliance_rate}%
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">{fw.summary_verdict}</p>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
                        <span className="tabular-nums">{fw.gaps.length} brecha(s)</span>
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </div>
                    </button>

                    {isOpen && fw.gaps.length > 0 && (
                      <div className="border-t border-line-subtle p-4 space-y-2.5 bg-canvas/50 animate-reveal-fade">
                        {fw.gaps.map((g) => (
                          <div
                            key={g.control_id}
                            className="interactive-row p-3.5 rounded-xl bg-surface-1/90 border border-line-subtle space-y-1.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-accent">{g.code}</span>
                                <span className="font-semibold text-slate-100">{g.title}</span>
                                <span className="px-2 py-0.5 rounded-md bg-red-500/12 border border-red-500/25 text-red-300 text-[10px] font-mono uppercase">
                                  {g.status === 'non_compliant'
                                    ? 'No conforme'
                                    : g.status === 'partial'
                                      ? 'Parcial'
                                      : 'Pendiente'}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500 uppercase">
                                  {g.criticality}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onJumpToControl(g.control_id)}
                                className="text-[11px] font-medium text-accent hover:text-cyan-200 underline underline-offset-2"
                              >
                                Abrir control / subir evidencia →
                              </button>
                            </div>
                            <p className="text-amber-200/85">
                              <strong className="text-amber-300">Por qué no se cumple:</strong> {g.why_not_compliant}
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

      {/* === INTERACTIVE SIMPLE QUESTIONNAIRE MODAL (PORTALED TO VIEWPORT TOP) === */}
      {modalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-4 sm:pt-8 px-3 sm:px-6 pb-4 animate-reveal-fade"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setModalOpen(false);
            }}
          >
            <div className="panel-elevated rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-modal-in urraka-workspace-scope">
            {/* Sticky Modal Header */}
            <div className="p-5 border-b border-line-subtle bg-surface-1/80 space-y-3 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-white flex items-center gap-2">
                    <ClipboardCheck className="w-5 h-5 text-accent" />
                    Test Rápido Sencillo · {audit.name}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {beginnerMode
                      ? 'Modo guiado activo: no necesitas saber ningún término técnico; responde según lo que hacéis hoy en vuestra empresa.'
                      : 'Responde con total naturalidad lo que aplicáis hoy en vuestra empresa. Puedes parar y guardar en cualquier momento.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
                  title="Cerrar sin guardar"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-40 h-1.5 rounded-full bg-surface-2 overflow-hidden">
                    <div className="h-full bg-accent transition-all duration-300" style={{ width: `${progressPct}%` }} />
                  </div>
                  <span className="text-xs font-mono text-slate-300 tabular-nums">
                    {answeredQuestionsCount} / {allQuestions.length} preguntas ({progressPct}%)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOnlyUnanswered((v) => !v)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-medium border transition-colors ${
                      onlyUnanswered
                        ? 'bg-accent/15 border-accent/35 text-accent'
                        : 'bg-canvas border-line-subtle text-slate-400 hover:text-white'
                    }`}
                  >
                    {onlyUnanswered ? 'Mostrando pendientes' : 'Ver solo sin responder'}
                  </button>

                  {frameworkTabs.length > 1 && (
                    <div className="flex flex-wrap gap-1 bg-canvas p-1 rounded-xl border border-line-subtle">
                      <button
                        type="button"
                        onClick={() => setFwFilter('ALL')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          fwFilter === 'ALL'
                            ? 'bg-surface-3 text-white border border-line'
                            : 'text-slate-400 hover:text-white border border-transparent'
                        }`}
                      >
                        Todas ({allQuestions.length})
                      </button>
                      {frameworkTabs.map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => setFwFilter(code)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                            fwFilter === code
                              ? 'bg-surface-3 text-white border border-line'
                              : 'text-slate-400 hover:text-white border border-transparent'
                          }`}
                        >
                          {code} ({allQuestions.filter((q) => q.frameworkCode === code).length})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {error && (
                <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">{error}</div>
              )}
            </div>

            {/* Scrollable Plain-Spanish Questions Body */}
            <div className="p-5 overflow-y-auto space-y-3 flex-1 bg-canvas/35">
              {visibleQuestions.length === 0 ? (
                <div className="p-8 rounded-2xl bg-surface-1/80 border border-line-subtle text-center space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" />
                  <div className="text-sm font-semibold text-white">¡Todas las preguntas de esta vista están respondidas!</div>
                  <p className="text-xs text-slate-400">
                    Pulsa «Guardar y ver resultado» abajo para calcular tu cumplimiento y ver qué mejorar.
                  </p>
                </div>
              ) : (
                visibleQuestions.map((item, idx) => {
                  const ans = subAnswers[item.key] || '';
                  const showDetails = !!expandedDetailKey[item.key];
                  const noteValue = controlNotes[item.control.id] || '';
                  return (
                    <div
                      key={item.key}
                      className={`p-4 rounded-xl bg-surface-1/90 border transition-colors space-y-3 ${
                        ans ? 'border-line' : 'border-line-subtle'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                              #{idx + 1}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-accent/10 border border-accent/25 text-accent font-mono text-[10px] font-semibold">
                              {item.frameworkCode}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-surface-2 border border-line-subtle text-[10px] text-slate-300 font-medium">
                              {item.question.topic}
                            </span>
                          </div>
                          <h3 className="text-[14px] font-semibold text-white leading-snug pt-0.5">
                            {item.question.question}
                          </h3>
                          <p className="text-xs text-slate-400 leading-relaxed">
                            {item.question.example}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedDetailKey((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                          }
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-canvas hover:bg-surface-2 border border-line-subtle text-[10px] text-slate-400 hover:text-slate-200 transition-colors"
                          title="Ver código de normativa y añadir nota opcional"
                        >
                          {noteValue ? (
                            <MessageSquarePlus className="w-3 h-3 text-accent" />
                          ) : (
                            <Info className="w-3 h-3" />
                          )}
                          {showDetails ? 'Ocultar' : 'Nota / norma'}
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { id: 'yes' as const, label: '✓ Sí', cls: 'border-emerald-500/50 bg-emerald-500/12 text-emerald-200' },
                          { id: 'partial' as const, label: '~ A medias', cls: 'border-amber-500/50 bg-amber-500/12 text-amber-200' },
                          { id: 'no' as const, label: '✕ No', cls: 'border-red-500/50 bg-red-500/12 text-red-200' },
                          { id: 'na' as const, label: '— No aplica', cls: 'border-line-strong bg-surface-3 text-slate-200' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={readOnly}
                            onClick={() => handleSetSubAnswer(item.key, opt.id)}
                            className={`btn-tactile py-2 px-3 rounded-xl border text-xs font-medium ${
                              ans === opt.id
                                ? opt.cls
                                : 'border-line-subtle bg-canvas text-slate-400 hover:border-line hover:text-slate-200'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      {showDetails && (
                        <div className="pt-2 border-t border-line-subtle space-y-2 animate-reveal-fade">
                          <div className="p-2.5 rounded-xl bg-canvas/80 border border-line-subtle text-[11px] text-slate-400 space-y-1">
                            <div>
                              <span className="font-mono text-accent font-semibold">
                                {item.frameworkCode} · {item.control.code}
                              </span>{' '}
                              — <strong className="text-slate-200">{item.control.title}</strong>
                            </div>
                            <div>
                              <strong className="text-slate-300">Evidencia útil:</strong> {item.control.expected_evidence}
                            </div>
                          </div>
                          <input
                            disabled={readOnly}
                            value={noteValue}
                            onChange={(e) => handleSetControlNote(item.control.id, e.target.value)}
                            placeholder="Nota opcional para este bloque (ej. «Lo tenemos con Microsoft 365» o «Pendiente de activar»)"
                            className="field-input w-full px-3 py-2 rounded-xl text-xs"
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Sticky Modal Footer */}
            <div className="p-4 border-t border-line-subtle bg-canvas/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
                >
                  Cerrar
                </button>
                <span className="hidden sm:inline text-[11px] font-mono text-slate-400 tabular-nums">
                  {answeredControlsCount}/{controls.length} controles calculados
                </span>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={handleSaveAndAnalyze}
                  disabled={saving}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl disabled:opacity-50 text-xs font-semibold"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  {saving ? 'Evaluando normativas...' : 'Guardar y ver resultado'}
                </button>
              )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
