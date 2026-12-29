import React from 'react';
import {
  CheckCircle2,
  Circle,
  GraduationCap,
  ArrowRight,
  Lightbulb,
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
  const controls = audit?.controls || [];
  const answered = controls.filter((c) => c.status !== 'pending').length;
  const evidences = audit?.stats?.evidence_count || 0;
  const hasSummary = Boolean(audit?.executive_summary?.trim());

  const steps = [
    {
      num: 1,
      title: 'Crea tu auditoría',
      done: Boolean(audit),
      tip: 'Elige qué normas quieres revisar (ENS si trabajas con sector público, RGPD si guardas datos de personas, ISO 27001 como estándar general o NIS2 para servicios esenciales). Puedes marcar varias a la vez.',
      actionLabel: audit ? 'Crear otra auditoría' : 'Crear auditoría ahora',
      onClick: onCreateAudit,
    },
    {
      num: 2,
      title: 'Comprueba tu asistente Nerdix',
      done: Boolean(aiConfig && (aiConfig.mode !== 'builtin' || aiConfig.last_status !== 'unverified')),
      tip: 'Nerdix ya viene listo para ayudarte sin instalar nada. Si más adelante quieres conectarlo a ChatGPT, Gemini o a una IA en tu propio ordenador, aquí tienes la guía paso a paso.',
      actionLabel: 'Ver opciones de Nerdix',
      onClick: onOpenAI,
    },
    {
      num: 3,
      title: 'Contesta el Test Rápido',
      done: controls.length > 0 && answered >= 1,
      tip: `Responde «Sí, lo tenemos», «A medias» o «No lo tenemos» (${answered}/${controls.length} respondidas). Al guardar se cerrará la ventana y te enseñaremos qué te falta por cumplir y por qué.`,
      actionLabel: 'Abrir Test Rápido',
      onClick: onOpenQuestionnaire,
    },
    {
      num: 4,
      title: 'Sube alguna prueba o archivo',
      done: evidences > 0,
      tip: 'Una prueba puede ser una captura de pantalla, un PDF de tu política de empresa o un Word. Guardamos cada archivo con una huella digital que demuestra que no se ha modificado.',
      actionLabel: 'Ir a Tareas y Pruebas',
      onClick: () => onGoTab('controls'),
    },
    {
      num: 5,
      title: 'Revisa un archivo o informe grande',
      done: analysesCount > 0,
      tip:
        analysesCount > 0
          ? `¡Completado! Ya has analizado ${analysesCount} archivo(s) grande(s) en esta auditoría.`
          : 'Sube un PDF de muchas páginas o un registro técnico para que Nerdix busque problemas de seguridad automáticamente y oculte datos personales.',
      actionLabel: 'Abrir Lector de Archivos',
      onClick: () => onGoTab('analyzer'),
    },
    {
      num: 6,
      title: 'Descarga tu informe final',
      done: hasSummary || hasExportedReport,
      tip:
        hasSummary || hasExportedReport
          ? '¡Completado! Ya tienes tu informe o resumen ejecutivo listo para entregar.'
          : 'Genera el resumen automático con Nerdix o descarga directamente tu informe en PDF o Word editable con todas las tablas e imágenes.',
      actionLabel: 'Ir a Descargar Informe',
      onClick: () => onGoTab('reports'),
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <div className="bg-gradient-to-r from-cyan-950/60 via-slate-900 to-emerald-950/40 border border-cyan-500/30 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center">
            <GraduationCap className="w-5 h-5 text-cyan-300" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              Ayuda Guiada Activada · 6 pasos sencillos para completar tu auditoría
            </h2>
            <p className="text-xs text-slate-300">
              Cada paso se marca en verde automáticamente cuando lo pruebas. Puedes desactivar esta ayuda arriba cuando quieras.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-mono font-bold">
          Progreso: {completedCount} / 6 pasos
        </span>
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
        {steps.map((s) => (
          <div
            key={s.num}
            className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2.5 ${
              s.done
                ? 'bg-emerald-500/10 border-emerald-500/30'
                : 'bg-slate-950/70 border-slate-800'
            }`}
          >
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                {s.done ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-cyan-400 shrink-0" />
                )}
                <span className="text-xs font-bold text-white">
                  Paso {s.num}: {s.title}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed flex items-start gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>{s.tip}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={s.onClick}
              className="inline-flex items-center justify-center gap-1 py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-cyan-500 hover:text-slate-950 text-cyan-300 text-[11px] font-bold transition"
            >
              {s.actionLabel}
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
