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
  onCreateAudit: () => void;
  onOpenAI: () => void;
  onOpenQuestionnaire: () => void;
  onGoTab: (tab: 'questionnaire' | 'controls' | 'analyzer' | 'reports' | 'saas') => void;
}

export const BeginnerGuideBanner: React.FC<Props> = ({
  audit,
  aiConfig,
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
      title: 'Elige normativas y crea tu auditoría',
      done: Boolean(audit),
      tip: '¿Dudas? ENS aplica a Adm. Públicas y proveedores; RGPD si tratas datos personales; ISO 27001 es el estándar general; NIS2 aplica a sectores esenciales/importantes. ¡Puedes combinar varias!',
      actionLabel: audit ? 'Crear otra auditoría' : 'Crear auditoría ahora',
      onClick: onCreateAudit,
    },
    {
      num: 2,
      title: 'Configura a Nerdix (tu asistente IA)',
      done: Boolean(aiConfig && (aiConfig.mode !== 'builtin' || aiConfig.last_status !== 'unverified')),
      tip: 'Puedes empezar ya con el Motor Integrado sin instalar nada, o pulsar aquí y abrir la guía paso a paso para conectar Ollama en local o Google Gemini gratis.',
      actionLabel: 'Abrir guía de Nerdix',
      onClick: onOpenAI,
    },
    {
      num: 3,
      title: 'Responde el Cuestionario Guiado',
      done: controls.length > 0 && answered >= Math.ceil(controls.length * 0.5),
      tip: `No hace falta tener todos los documentos hoy. Responde Sí / Parcial / No a las preguntas (${answered}/${controls.length} respondidas) y Urraka te dirá qué normativas fallan y por qué.`,
      actionLabel: 'Abrir Cuestionario Guiado',
      onClick: onOpenQuestionnaire,
    },
    {
      num: 4,
      title: 'Sube evidencias a los controles clave',
      done: evidences > 0,
      tip: 'Una evidencia puede ser una captura de pantalla del MFA, una foto del rack cerrado o el PDF de tu política firmada. Urraka calcula su huella SHA-256 automáticamente.',
      actionLabel: 'Ir a Controles',
      onClick: () => onGoTab('controls'),
    },
    {
      num: 5,
      title: '(Opcional) Analiza volcados o PDFs enormes',
      done: false,
      tip: 'Si tienes informes técnicos gigantes (escaneos de vulnerabilidades, logs o auditorías de móviles de miles de páginas), súbelos aquí para que Nerdix extraiga solo los riesgos relevantes.',
      actionLabel: 'Abrir Analizador',
      onClick: () => onGoTab('analyzer'),
    },
    {
      num: 6,
      title: 'Genera el Resumen y descarga el Informe',
      done: hasSummary,
      tip: 'Pulsa «Generar Resumen Ejecutivo con Nerdix» y descarga el informe completo en PDF o Word editable (.docx) con tablas, imágenes y firmas SHA-256.',
      actionLabel: 'Ir a Informes',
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
              Modo Novato Activado · Guía Paso a Paso de tu Auditoría
            </h2>
            <p className="text-xs text-slate-300">
              Sigue estos pasos en orden para completar tu documentación normativa sin perderte.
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
