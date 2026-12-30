import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Droplets,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  LayoutTemplate,
  Loader2,
  Palette,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type {
  AuditProject,
  ReportBrandingConfig,
  ReportOrientation,
  ReportPageSize,
  ReportTemplateStyle,
} from '../types';

interface Props {
  audit: AuditProject;
  readOnly: boolean;
  execSummary: string;
  summaryLoading: boolean;
  onExecSummaryChange: (value: string) => void;
  onGenerateSummary: () => Promise<void>;
  onSaveSummary: () => Promise<void>;
  onExported: (fmt: 'pdf' | 'docx' | 'markdown') => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_BRANDING: ReportBrandingConfig = {
  company_logo_data: '',
  report_template: 'executive',
  page_size: 'A4',
  orientation: 'portrait',
  primary_color: '#0f172a',
  accent_color: '#0ea5e9',
  watermark_enabled: false,
  watermark_text: 'CONFIDENCIAL',
  watermark_opacity: 0.1,
  confidentiality_label: 'CONFIDENCIAL',
  header_text: '',
  footer_text: '',
  show_urraka_branding: true,
  include_cover_page: true,
  include_executive_summary: true,
  include_domain_breakdown: true,
  include_evidence_images: true,
  include_evidence_hashes: true,
  include_massive_analyses: true,
};

const COLOR_PRESETS: { name: string; primary: string; accent: string }[] = [
  { name: 'Obsidian & Cyan', primary: '#0f172a', accent: '#0ea5e9' },
  { name: 'Azul Corporativo', primary: '#1e3a8a', accent: '#2563eb' },
  { name: 'Esmeralda Audit', primary: '#064e3b', accent: '#10b981' },
  { name: 'Grafito & Ámbar', primary: '#1f2937', accent: '#d97706' },
  { name: 'Borgoña Legal', primary: '#4c0519', accent: '#e11d48' },
  { name: 'Índigo Ejecutivo', primary: '#312e81', accent: '#7c3aed' },
];

const WATERMARK_PRESETS = ['CONFIDENCIAL', 'BORRADOR', 'USO INTERNO', 'SOLO AUDITORÍA', 'RESTRINGIDO'];

const TEMPLATE_OPTIONS: { id: ReportTemplateStyle; label: string; desc: string }[] = [
  {
    id: 'executive',
    label: 'Ejecutivo Moderno',
    desc: 'Portada con banda superior, KPIs destacados y maquetación limpia para dirección.',
  },
  {
    id: 'corporate',
    label: 'Corporativo Clásico',
    desc: 'Portada formal con franja lateral vertical estilo consultora / auditoría externa.',
  },
  {
    id: 'technical',
    label: 'Técnico Compacto',
    desc: 'Sin salto de portada, márgenes optimizados y alta densidad para equipos IT.',
  },
];

export const ReportsTab: React.FC<Props> = ({
  audit,
  readOnly,
  execSummary,
  summaryLoading,
  onExecSummaryChange,
  onGenerateSummary,
  onSaveSummary,
  onExported,
  onNotify,
}) => {
  const [branding, setBranding] = useState<ReportBrandingConfig>(DEFAULT_BRANDING);
  const [loadingBranding, setLoadingBranding] = useState(true);
  const [selectedFormat, setSelectedFormat] = useState<'pdf' | 'docx' | 'markdown'>('pdf');
  const [exportingFmt, setExportingFmt] = useState<'pdf' | 'docx' | 'markdown' | null>(null);
  const [savingBranding, setSavingBranding] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingBranding(true);
    api
      .getReportBranding()
      .then((cfg) => {
        if (active) {
          setBranding(cfg);
          setDirty(false);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingBranding(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const updateField = <K extends keyof ReportBrandingConfig>(key: K, value: ReportBrandingConfig[K]) => {
    setBranding((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const handleSaveBranding = async () => {
    setSavingBranding(true);
    setErr('');
    try {
      const { company_logo_data: _ignored, ...payload } = branding;
      const saved = await api.updateReportBranding(payload);
      setBranding(saved);
      setDirty(false);
      onNotify('Estilo y marca de informes guardados para tu organización.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo guardar la configuración de informes.');
    } finally {
      setSavingBranding(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoBusy(true);
    setErr('');
    try {
      const updated = await api.uploadReportLogo(file);
      setBranding((prev) => ({ ...prev, company_logo_data: updated.company_logo_data }));
      onNotify('Logotipo de empresa cargado y optimizado para informes (PNG sin metadatos EXIF).');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error subiendo el logotipo.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleLogoDelete = async () => {
    setLogoBusy(true);
    setErr('');
    try {
      const updated = await api.deleteReportLogo();
      setBranding((prev) => ({ ...prev, company_logo_data: updated.company_logo_data }));
      onNotify('Logotipo eliminado de los informes.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error eliminando el logotipo.');
    } finally {
      setLogoBusy(false);
    }
  };

  const handleDownload = async (fmt: 'pdf' | 'docx' | 'markdown') => {
    setExportingFmt(fmt);
    setErr('');
    try {
      const { company_logo_data: _ignored, ...options } = branding;
      const prefix = branding.show_urraka_branding
        ? 'Urraka'
        : (audit.organization || 'Empresa').replace(/\s+/g, '_');
      const suggestedName = `${prefix}_${audit.framework_code}_${audit.name.replace(/\s+/g, '_')}`;
      await api.downloadCustomReport(audit.id, fmt, options, suggestedName);
      onExported(fmt);
    } catch (e) {
      setErr(e instanceof Error ? e.message : `No se pudo generar el informe ${fmt.toUpperCase()}.`);
    } finally {
      setExportingFmt(null);
    }
  };

  const fwLabel =
    audit.framework_codes && audit.framework_codes.length > 1
      ? audit.framework_codes.join(' + ')
      : audit.framework_name || audit.framework_code;

  return (
    <div className="space-y-6">
      {err && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 border-l-2 border-l-red-400 text-red-200 text-xs animate-reveal-fade">
          {err}
        </div>
      )}

      {/* MAIN TWO-COLUMN STUDIO: CUSTOMIZATION CONTROLS + LIVE VISUAL PREVIEW */}
      <div className="grid xl:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (7 cols): BRANDING, FORMAT, WATERMARK & SECTIONS */}
        <div className="xl:col-span-7 space-y-4">
          {/* 1. FORMAT SELECTOR */}
          <div className="panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-accent" />
                  Formato de Salida
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Elige el archivo que necesitas entregar; tu logo, colores y marca de agua se aplican al generarlo.
                </p>
              </div>
              {loadingBranding && <Loader2 className="w-4 h-4 animate-spin text-accent" />}
            </div>

            <div className="grid sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'pdf' as const,
                  title: 'Informe PDF',
                  badge: '.PDF',
                  icon: FileText,
                  desc: 'Maquetado final listo para dirección, clientes o auditoría.',
                },
                {
                  id: 'docx' as const,
                  title: 'Word Editable',
                  badge: '.DOCX',
                  icon: FileSpreadsheet,
                  desc: 'Editable con logo, encabezados y marca de agua Word.',
                },
                {
                  id: 'markdown' as const,
                  title: 'Markdown',
                  badge: '.MD',
                  icon: FileCode2,
                  desc: 'Ligero para Git, Confluence, Notion o wikis técnicas.',
                },
              ].map((item) => {
                const Icon = item.icon;
                const active = selectedFormat === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedFormat(item.id)}
                    className={`btn-tactile text-left p-3.5 rounded-xl border space-y-1.5 transition-all ${
                      active
                        ? 'bg-accent/10 border-accent/45 text-white'
                        : 'bg-canvas/75 border-line-subtle text-slate-300 hover:border-line'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-xs text-white">
                        <Icon className={`w-3.5 h-3.5 ${active ? 'text-accent' : 'text-slate-400'}`} />
                        {item.title}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-surface-2 font-mono text-[10px] text-slate-300">
                        {item.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. COMPANY LOGO & VISUAL IDENTITY */}
          <div className="panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Palette className="w-4 h-4 text-accent" />
                  Identidad Corporativa y Logotipo
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sube el logo de tu empresa (ideal en PNG con fondo transparente) y define los colores corporativos del informe.
                </p>
              </div>
            </div>

            {/* Logo uploader box */}
            <div className="p-3.5 rounded-xl bg-canvas/75 border border-line-subtle flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-24 h-14 rounded-xl bg-white/95 border border-white/20 flex items-center justify-center p-2 shrink-0 overflow-hidden">
                  {branding.company_logo_data ? (
                    <img
                      src={branding.company_logo_data}
                      alt="Logo empresa"
                      className="max-w-full max-h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] font-mono text-slate-500 text-center leading-tight">Sin logo</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Logotipo de tu organización</div>
                  <div className="text-[11px] text-slate-400">
                    PNG, JPG o WebP (máx. 2 MB). Se inserta en la portada de PDF y DOCX.
                  </div>
                </div>
              </div>

              {!readOnly && (
                <div className="flex items-center gap-2">
                  <label className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-accent cursor-pointer">
                    {logoBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImagePlus className="w-3.5 h-3.5" />}
                    {branding.company_logo_data ? 'Cambiar logo' : 'Subir logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={logoBusy}
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {branding.company_logo_data && (
                    <button
                      type="button"
                      disabled={logoBusy}
                      onClick={handleLogoDelete}
                      className="p-2 rounded-xl bg-white/[0.04] hover:bg-red-500/15 text-slate-400 hover:text-red-300 transition-colors"
                      title="Quitar logotipo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Template + Page size + Orientation */}
            <div className="space-y-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <LayoutTemplate className="w-3.5 h-3.5 text-slate-500" />
                Diseño y Maquetación
              </div>
              <div className="grid sm:grid-cols-3 gap-2">
                {TEMPLATE_OPTIONS.map((tpl) => {
                  const active = branding.report_template === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => updateField('report_template', tpl.id)}
                      className={`btn-tactile text-left p-3 rounded-xl border transition-all ${
                        active
                          ? 'bg-surface-3 border-accent/45 text-white'
                          : 'bg-canvas/70 border-line-subtle text-slate-300 hover:border-line'
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">{tpl.label}</div>
                      <div className="text-[10.5px] text-slate-400 mt-1 leading-snug">{tpl.desc}</div>
                    </button>
                  );
                })}
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Tamaño de página</label>
                  <select
                    disabled={readOnly}
                    value={branding.page_size}
                    onChange={(e) => updateField('page_size', e.target.value as ReportPageSize)}
                    className="field-input w-full px-3 py-2 rounded-xl"
                  >
                    <option value="A4">A4 Estándar Europeo (210 × 297 mm)</option>
                    <option value="LETTER">Carta US / Letter (216 × 279 mm)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Orientación</label>
                  <select
                    disabled={readOnly}
                    value={branding.orientation}
                    onChange={(e) => updateField('orientation', e.target.value as ReportOrientation)}
                    className="field-input w-full px-3 py-2 rounded-xl"
                  >
                    <option value="portrait">Vertical (Portrait)</option>
                    <option value="landscape">Horizontal (Landscape · ideal para tablas anchas)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Color presets & pickers */}
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Colores corporativos
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        setBranding((prev) => ({ ...prev, primary_color: p.primary, accent_color: p.accent }));
                        setDirty(true);
                      }}
                      title={p.name}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-canvas border border-line-subtle hover:border-line text-[10px] text-slate-300"
                    >
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.primary }} />
                      <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.accent }} />
                      <span className="hidden sm:inline">{p.name.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-canvas/75 border border-line-subtle">
                  <span className="text-slate-300">Color principal</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-400 uppercase">{branding.primary_color}</span>
                    <input
                      type="color"
                      disabled={readOnly}
                      value={branding.primary_color}
                      onChange={(e) => updateField('primary_color', e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </label>

                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-canvas/75 border border-line-subtle">
                  <span className="text-slate-300">Color de acento</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-400 uppercase">{branding.accent_color}</span>
                    <input
                      type="color"
                      disabled={readOnly}
                      value={branding.accent_color}
                      onChange={(e) => updateField('accent_color', e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </label>
              </div>
            </div>
          </div>

          {/* 3. WATERMARK, CONFIDENTIALITY & HEADER/FOOTER */}
          <div className="panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-accent" />
                  Marca de Agua, Confidencialidad y Pie de Página
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Protege el documento con marca diagonal en todas las páginas y textos propios en encabezado y pie.
                </p>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-white shrink-0">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={branding.watermark_enabled}
                  onChange={(e) => updateField('watermark_enabled', e.target.checked)}
                  className="rounded accent-cyan-400 w-4 h-4"
                />
                Marca de agua
              </label>
            </div>

            {branding.watermark_enabled && (
              <div className="p-3.5 rounded-xl bg-canvas/75 border border-line-subtle space-y-3 text-xs animate-reveal-fade">
                <div className="flex flex-wrap gap-1.5">
                  {WATERMARK_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={readOnly}
                      onClick={() => updateField('watermark_text', preset)}
                      className={`px-2.5 py-1 rounded-lg border font-mono text-[10px] transition-colors ${
                        branding.watermark_text.toUpperCase() === preset
                          ? 'bg-accent/15 border-accent/40 text-accent'
                          : 'bg-surface-1 border-line-subtle text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Texto de la marca de agua</label>
                    <input
                      disabled={readOnly}
                      maxLength={48}
                      value={branding.watermark_text}
                      onChange={(e) => updateField('watermark_text', e.target.value)}
                      placeholder="CONFIDENCIAL"
                      className="field-input w-full px-3 py-2 rounded-xl uppercase font-mono"
                    />
                  </div>
                  <div>
                    <label className="flex items-center justify-between text-slate-400 mb-1">
                      <span>Intensidad / opacidad</span>
                      <span className="font-mono text-accent">{Math.round(branding.watermark_opacity * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      disabled={readOnly}
                      min={0.04}
                      max={0.25}
                      step={0.01}
                      value={branding.watermark_opacity}
                      onChange={(e) => updateField('watermark_opacity', parseFloat(e.target.value))}
                      className="w-full accent-cyan-400 mt-2"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Etiqueta de clasificación</label>
                <input
                  disabled={readOnly}
                  maxLength={40}
                  value={branding.confidentiality_label}
                  onChange={(e) => updateField('confidentiality_label', e.target.value)}
                  placeholder="CONFIDENCIAL / USO INTERNO"
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Encabezado personalizado</label>
                <input
                  disabled={readOnly}
                  maxLength={120}
                  value={branding.header_text}
                  onChange={(e) => updateField('header_text', e.target.value)}
                  placeholder={`Por defecto: ${audit.organization}`}
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Pie de página personalizado</label>
                <input
                  disabled={readOnly}
                  maxLength={140}
                  value={branding.footer_text}
                  onChange={(e) => updateField('footer_text', e.target.value)}
                  placeholder="Ej. Propiedad de Mi Empresa · Prohibida copia"
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
              </div>
            </div>
          </div>

          {/* 4. SECTIONS & WHITE-LABEL */}
          <div className="panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-accent" />
              Secciones y Marca Blanca
            </h3>
            <div className="grid sm:grid-cols-2 gap-2 text-xs">
              {(
                [
                  ['include_cover_page', 'Incluir portada formal independiente'],
                  ['include_executive_summary', 'Incluir Resumen Ejecutivo'],
                  ['include_domain_breakdown', 'Incluir tabla de cumplimiento por dominio'],
                  ['include_evidence_images', 'Incrustar imágenes de evidencias'],
                  ['include_evidence_hashes', 'Mostrar huellas SHA-256 (cadena de custodia)'],
                  ['include_massive_analyses', 'Incluir análisis masivos IA'],
                  ['show_urraka_branding', 'Mostrar sello «Generado con Urraka» (desactivar = marca blanca)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-canvas/70 border border-line-subtle hover:border-line cursor-pointer text-slate-200"
                >
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={branding[key]}
                    onChange={(e) => updateField(key, e.target.checked)}
                    className="rounded accent-cyan-400 w-4 h-4 shrink-0"
                  />
                  <span className="leading-snug">{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): LIVE PAPER PREVIEW + PRIMARY DOWNLOAD ACTIONS */}
        <div className="xl:col-span-5 xl:sticky xl:top-20 space-y-4">
          <div className="panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Eye className="w-4 h-4 text-accent" />
                Vista Previa de Portada
              </span>
              <span className="font-mono text-[10px] text-slate-400 uppercase">
                {branding.page_size} · {branding.orientation === 'landscape' ? 'Horizontal' : 'Vertical'} ·{' '}
                {selectedFormat.toUpperCase()}
              </span>
            </div>

            {/* Simulated Paper Sheet */}
            <div className="flex justify-center py-2">
              <div
                className={`relative bg-white text-slate-900 rounded-lg shadow-2xl overflow-hidden transition-all duration-500 border border-slate-300 ${
                  branding.orientation === 'landscape' ? 'w-full aspect-[1.41/1]' : 'w-[86%] max-w-[330px] aspect-[1/1.38]'
                }`}
              >
                {/* Template accent stripe */}
                {branding.include_cover_page && branding.report_template === 'executive' && (
                  <>
                    <div className="h-2.5 w-full" style={{ backgroundColor: branding.primary_color }} />
                    <div className="h-1 w-full" style={{ backgroundColor: branding.accent_color }} />
                  </>
                )}
                {branding.include_cover_page && branding.report_template === 'corporate' && (
                  <>
                    <div
                      className="absolute left-0 top-0 bottom-0 w-2.5"
                      style={{ backgroundColor: branding.primary_color }}
                    />
                    <div
                      className="absolute left-2.5 top-0 bottom-0 w-0.5"
                      style={{ backgroundColor: branding.accent_color }}
                    />
                  </>
                )}

                {/* Live Diagonal Watermark */}
                {branding.watermark_enabled && branding.watermark_text && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
                    <span
                      className="font-extrabold tracking-widest uppercase whitespace-nowrap text-center"
                      style={{
                        color: branding.primary_color,
                        opacity: Math.max(0.08, Math.min(0.32, branding.watermark_opacity * 1.4)),
                        transform: 'rotate(-36deg)',
                        fontSize: branding.watermark_text.length > 16 ? '18px' : '26px',
                      }}
                    >
                      {branding.watermark_text}
                    </span>
                  </div>
                )}

                {/* Sheet inner content */}
                <div
                  className={`relative z-10 h-full flex flex-col justify-between p-5 ${
                    branding.include_cover_page && branding.report_template === 'corporate' ? 'pl-7' : ''
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Logo & Classification */}
                    <div className="flex items-start justify-between gap-2">
                      {branding.company_logo_data ? (
                        <img
                          src={branding.company_logo_data}
                          alt="Logo"
                          className="h-8 max-w-[120px] object-contain"
                        />
                      ) : (
                        <div className="text-[9px] font-bold tracking-wider uppercase text-slate-400">
                          {audit.organization}
                        </div>
                      )}
                      {branding.confidentiality_label && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[8px] font-bold uppercase text-white shrink-0"
                          style={{ backgroundColor: branding.accent_color }}
                        >
                          {branding.confidentiality_label}
                        </span>
                      )}
                    </div>

                    {/* Eyebrow + Title */}
                    <div>
                      <div
                        className="text-[7.5px] font-bold uppercase tracking-wider"
                        style={{ color: branding.accent_color }}
                      >
                        {branding.show_urraka_branding
                          ? 'URRAKA · INFORME DE CUMPLIMIENTO'
                          : `${audit.organization} · INFORME DE CUMPLIMIENTO`}
                      </div>
                      <div
                        className="font-bold leading-tight mt-0.5 line-clamp-2"
                        style={{
                          color: branding.primary_color,
                          fontSize: branding.report_template === 'technical' ? '12px' : '15px',
                        }}
                      >
                        {audit.name}
                      </div>
                      {branding.header_text && (
                        <div className="text-[8.5px] text-slate-500 mt-0.5 truncate">{branding.header_text}</div>
                      )}
                      <div className="h-[1.5px] w-full mt-2" style={{ backgroundColor: branding.accent_color }} />
                    </div>

                    {/* Mini Meta & KPI blocks */}
                    <div className="grid grid-cols-2 gap-1.5 text-[7.5px]">
                      <div className="p-1.5 rounded bg-slate-100 border border-slate-200">
                        <div className="text-slate-500">Organización</div>
                        <div className="font-semibold text-slate-800 truncate">{audit.organization}</div>
                      </div>
                      <div className="p-1.5 rounded bg-slate-100 border border-slate-200">
                        <div className="text-slate-500">Normativa</div>
                        <div className="font-semibold text-slate-800 truncate">{fwLabel}</div>
                      </div>
                    </div>

                    <div className="rounded overflow-hidden border border-slate-200">
                      <div
                        className="grid grid-cols-3 text-center text-[7px] font-bold text-white py-1"
                        style={{ backgroundColor: branding.primary_color }}
                      >
                        <span>Cumplimiento</span>
                        <span>Madurez</span>
                        <span>Evidencias</span>
                      </div>
                      <div className="grid grid-cols-3 text-center text-[9px] font-bold bg-slate-50 py-1.5">
                        <span style={{ color: branding.accent_color }}>{audit.stats.compliance_rate}%</span>
                        <span className="text-slate-800">{audit.stats.avg_maturity}/5</span>
                        <span className="text-slate-800">{audit.stats.evidence_count}</span>
                      </div>
                    </div>

                    {/* Active sections chips */}
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {branding.include_executive_summary && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[7px] text-slate-600">Resumen</span>
                      )}
                      {branding.include_domain_breakdown && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[7px] text-slate-600">Dominios</span>
                      )}
                      {branding.include_evidence_images && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[7px] text-slate-600">Imágenes</span>
                      )}
                      {branding.include_evidence_hashes && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[7px] text-slate-600">SHA-256</span>
                      )}
                    </div>
                  </div>

                  {/* Mini Footer */}
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[7px] text-slate-500">
                    <span className="truncate max-w-[75%]">
                      {[branding.footer_text || audit.organization, branding.show_urraka_branding ? 'Generado con Urraka' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span>Pág. 1</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Primary Download & Save Defaults Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={exportingFmt !== null}
                onClick={() => handleDownload(selectedFormat)}
                className="btn-primary w-full py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {exportingFmt === selectedFormat ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {exportingFmt === selectedFormat
                  ? 'Generando informe personalizado...'
                  : `Descargar informe en .${selectedFormat === 'markdown' ? 'MD' : selectedFormat.toUpperCase()}`}
              </button>

              {!readOnly && (
                <button
                  type="button"
                  disabled={savingBranding}
                  onClick={handleSaveBranding}
                  className="btn-secondary w-full py-2 px-4 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-2"
                >
                  {savingBranding ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : dirty ? (
                    <Save className="w-3.5 h-3.5 text-accent" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {dirty ? 'Guardar estilo como predeterminado de la empresa' : 'Estilo guardado para tu empresa'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* EXECUTIVE SUMMARY EDITOR */}
      <div className="panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Resumen Ejecutivo del Informe</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Se incluirá en la sección inicial de tus informes PDF, DOCX y Markdown.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={onGenerateSummary}
              disabled={summaryLoading}
              className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-100 border-violet-500/30 hover:border-violet-400/50"
            >
              {summaryLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-violet-300" />
              )}
              Redactar con Nerdix IA
            </button>
          )}
        </div>

        <textarea
          rows={8}
          disabled={readOnly}
          value={execSummary}
          onChange={(e) => onExecSummaryChange(e.target.value)}
          placeholder="Pulsa «Redactar con Nerdix IA» o escribe las conclusiones ejecutivas de la auditoría..."
          className="field-input w-full p-4 rounded-xl text-xs leading-relaxed"
        />

        {!readOnly && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onSaveSummary}
              className="btn-accent px-4 py-2 rounded-xl text-xs font-bold"
            >
              Guardar resumen ejecutivo
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
