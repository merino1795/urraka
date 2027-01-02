import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  GraduationCap,
} from 'lucide-react';
import type { AuditProject, UserAIConfig } from '../types';

interface Props {
  audit: AuditProject | null;
  aiConfig: UserAIConfig | null;
  analysesCount: number;
  hasExportedReport: boolean;
  onCreateAudit: () => void;
  onOpenAI: () => void;
  onOpenQuestionnaire: () => void;
  onGoTab: (tab: 'questionnaire' | 'controls' | 'analyzer' | 'reports' | 'saas') => void;
}

export const BeginnerGuideBanner: React.FC<Props> = ({
  audit,
  aiConfig,
  analysesCount,
  hasExportedReport,
  onCreateAudit,
  onOpenAI,
  onOpenQuestionnaire,
  onGoTab,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const controls = audit?.controls || [];
  const answered = controls.filter((c) => c.status !== 'pending').length;
  const evidences = audit?.stats?.evidence_count || 0;
  const hasSummary = Boolean(audit?.executive_summary?.trim());

  const handleGoStepTab = (tab: 'questionnaire' | 'controls' | 'analyzer' | 'reports' | 'saas') => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setCollapsed(true);
    }
    onGoTab(tab);
  };

  const steps = [
    {
      num: 1,
      title: 'Crea tu auditoría',
      done: Boolean(audit),
      tip: 'Selecciona ENS, RGPD, ISO 27001 o NIS2 (puedes combinar varias normativas en un único proyecto).',
      actionLabel: audit ? 'Nueva auditoría' : 'Crear auditoría',
      onClick: onCreateAudit,
    },
    {
      num: 2,
      title: 'Verifica Nerdix IA',
      done: Boolean(aiConfig && (aiConfig.mode !== 'builtin' || aiConfig.last_status !== 'unverified')),
      tip: 'Nerdix viene listo de serie. También puedes enlazar Ollama, LM Studio, Gemini u OpenAI.',
      actionLabel: 'Configurar Nerdix',
      onClick: onOpenAI,
    },
    {
      num: 3,
      title: 'Completa el Test Rápido',
      done: controls.length > 0 && answered >= 1,
      tip: `${answered}/${controls.length} controles evaluados. Genera el mapa de brechas por normativa al instante.`,
      actionLabel: 'Abrir Test Rápido',
      onClick: onOpenQuestionnaire,
    },
    {
      num: 4,
      title: 'Custodia una evidencia',
      done: evidences > 0,
      tip: 'Sube una captura o PDF corporativo; Urraka calcula su huella criptográfica SHA-256.',
      actionLabel: 'Ir a Controles',
      onClick: () => handleGoStepTab('controls'),
    },
    {
      num: 5,
      title: 'Analiza un volcado grande',
      done: analysesCount > 0,
      tip:
        analysesCount > 0
          ? `${analysesCount} archivo(s) analizado(s) con detección automática de brechas.`
          : 'Sube un PDF extenso o log técnico para extraer hallazgos con redacción de PII.',
      actionLabel: 'Abrir Analizador',
      onClick: () => handleGoStepTab('analyzer'),
    },
    {
      num: 6,
      title: 'Emite el informe final',
      done: hasSummary || hasExportedReport,
      tip:
        hasSummary || hasExportedReport
          ? 'Resumen ejecutivo o entregable ya disponible para descarga.'
          : 'Genera el resumen ejecutivo con Nerdix y exporta en PDF, DOCX o Markdown.',
      actionLabel: 'Ir a Informes',
      onClick: () => handleGoStepTab('reports'),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);
  const nextStep = steps.find((s) => !s.done);

  return (
    <section className="panel rounded-2xl overflow-hidden animate-reveal-up">
      {/* Header strip */}
      <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-accent/10 border border-accent/25 flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4 text-accent" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xs sm:text-sm font-bold text-white">
                Flujo guiado de auditoría
              </h2>
              <span className="px-2 py-0.5 rounded bg-surface-2 border border-line-subtle font-mono text-[10px] text-slate-300 tabular-nums">
                {completedCount} / {steps.length} completados
              </span>
            </div>
            {collapsed && nextStep && (
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                Siguiente paso recomendado: <span className="text-slate-200 font-medium">{nextStep.title}</span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-2 w-32">
            <div className="h-1.5 flex-1 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-all duration-700 ease-spring"
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="font-mono text-[10px] text-slate-400 tabular-nums w-7 text-right">{pct}%</span>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium"
          >
            {collapsed ? 'Ver pasos' : 'Ocultar'}
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Smooth Expandable checklist grid (CSS Grid height animation) */}
      <div className="accordion-shell" data-collapsed={collapsed ? 'true' : 'false'}>
        <div className="accordion-inner">
          <div className="px-5 pb-5 pt-1">
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2.5 pt-2 stagger-list">
              {steps.map((s) => {
                const isNext = nextStep?.num === s.num;
                return (
                  <div
                    key={s.num}
                    className={`interactive-row p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                      s.done
                        ? 'bg-emerald-500/[0.045] border-emerald-500/20'
                        : isNext
                          ? 'bg-white/[0.04] border-accent/30'
                          : 'bg-black/25 border-white/[0.05]'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {s.done ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <Circle
                              className={`w-4 h-4 shrink-0 ${isNext ? 'text-accent' : 'text-slate-600'}`}
                            />
                          )}
                          <span className="text-xs font-semibold text-slate-100 truncate">
                            {s.num}. {s.title}
                          </span>
                        </div>
                        {isNext && (
                          <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent font-mono text-[9px] font-semibold uppercase shrink-0">
                            Siguiente
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed pl-6">{s.tip}</p>
                    </div>

                    <div className="pl-6">
                      <button
                        type="button"
                        onClick={s.onClick}
                        className={`group btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                          isNext
                            ? 'bg-accent/15 hover:bg-accent/25 text-accent border border-accent/25'
                            : 'bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 hover:text-white border border-white/[0.06]'
                        }`}
                      >
                        <span>{s.actionLabel}</span>
                        <ArrowRight className="w-3 h-3 transition-transform duration-300 group-hover:translate-x-0.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
