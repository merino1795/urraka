import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Building2,
  ClipboardCheck,
  Crown,
  Download,
  FileSearch,
  FileText,
  FolderPlus,
  Globe,
  GraduationCap,
  LifeBuoy,
  Loader2,
  LogOut,
  MailCheck,
  Radar,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, clearStoredTokens, getStoredTokens } from './api';
import { AccountSecurityAndSupportModal } from './components/AccountSecurityAndSupportModal';
import { AIConnectionModal } from './components/AIConnectionModal';
import { AuthScreen } from './components/AuthScreen';
import { BeginnerGuideBanner } from './components/BeginnerGuideBanner';
import { ControlDrawer } from './components/ControlDrawer';
import { MassiveAnalyzerTab } from './components/MassiveAnalyzerTab';
import { OsintDomainTab } from './components/OsintDomainTab';
import { PlatformAdminTab } from './components/PlatformAdminTab';
import { QuestionnaireTab } from './components/QuestionnaireTab';
import { SaaSWorkspaceTab } from './components/SaaSWorkspaceTab';
import { SecurityShieldTab } from './components/SecurityShieldTab';
import { VulnerabilityManagerTab } from './components/VulnerabilityManagerTab';
import type {
  AuditControl,
  AuditProject,
  Framework,
  Tenant,
  TenantStorageConfig,
  User,
  UserAIConfig,
} from './types';

type ActiveTab = 'questionnaire' | 'controls' | 'analyzer' | 'shield' | 'osint' | 'vulns' | 'reports' | 'saas' | 'platform_admin';

const CLIENT_ROLE_LABEL: Record<string, string> = {
  owner: 'Cliente · Responsable',
  admin: 'Cliente · Admin Empresa',
  dpo: 'Cliente · DPO',
  auditor: 'Cliente · Auditor',
  viewer: 'Cliente · Solo Lectura',
};

const STATUS_BADGE: Record<string, string> = {
  compliant: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  partial: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  non_compliant: 'bg-red-500/20 text-red-300 border-red-500/40',
  pending: 'bg-slate-700/60 text-slate-300 border-slate-600',
  not_applicable: 'bg-slate-800 text-slate-500 border-slate-700',
};

const STATUS_TEXT: Record<string, string> = {
  compliant: 'Conforme',
  partial: 'Parcial',
  non_compliant: 'No conforme',
  pending: 'Pendiente',
  not_applicable: 'No aplica',
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);

  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [frameworks, setFrameworks] = useState<Framework[]>([]);
  const [audits, setAudits] = useState<AuditProject[]>([]);
  const [selectedAudit, setSelectedAudit] = useState<AuditProject | null>(null);
  const [selectedControlId, setSelectedControlId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('questionnaire');
  const [openQuestionnaireModal, setOpenQuestionnaireModal] = useState(false);
  const [beginnerMode, setBeginnerMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('urraka_beginner_mode');
    return saved === null ? true : saved === 'true';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [frameworkFilter, setFrameworkFilter] = useState<string>('all');

  // BYOAI & Sovereign Storage state (auto-opens on login for Local AI / dynamic IP verification!)
  const [aiConfig, setAiConfig] = useState<UserAIConfig | null>(null);
  const [storageConfig, setStorageConfig] = useState<TenantStorageConfig | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiLoginPrompt, setAiLoginPrompt] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<'security' | 'support'>('security');
  const [demoVerifyCode, setDemoVerifyCode] = useState('');

  // New audit modal (multi-framework selection!)
  const [newAuditOpen, setNewAuditOpen] = useState(false);
  const [newFrameworks, setNewFrameworks] = useState<string[]>(['ENS']);
  const [newName, setNewName] = useState('');
  const [newOrg, setNewOrg] = useState('');
  const [newScope, setNewScope] = useState('');

  // Report summary & Beginner progress tracking (Steps 5 & 6)
  const [execSummary, setExecSummary] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [analysesCount, setAnalysesCount] = useState(0);
  const [hasExportedReport, setHasExportedReport] = useState(false);
  const [toast, setToast] = useState('');

  const readOnly = user?.role === 'viewer';

  const loadWorkspaceData = async (isFreshLogin = false) => {
    const [t, fws, auds, cfg, stCfg] = await Promise.all([
      api.getTenant(),
      api.listFrameworks(),
      api.listAudits(),
      api.getAIConfig(),
      api.getStorageConfig(),
    ]);
    setTenant(t);
    setFrameworks(fws);
    setAudits(auds);
    setAiConfig(cfg);
    setStorageConfig(stCfg);
    setNewOrg(t.name);

    // Prompt user on EVERY login to confirm/update AI connection (mandatory for Local AI dynamic IP!)
    if (isFreshLogin && (cfg.mode === 'local' || cfg.prompt_on_login)) {
      setAiLoginPrompt(true);
      setAiModalOpen(true);
    }

    if (auds.length > 0) {
      const [detail, anList] = await Promise.all([
        api.getAudit(auds[0].id),
        api.listAnalyses(auds[0].id).catch(() => []),
      ]);
      setSelectedAudit(detail);
      setExecSummary(detail.executive_summary || '');
      setAnalysesCount(anList.length);
      setHasExportedReport(localStorage.getItem(`urraka_exported_${detail.id}`) === 'true');
    } else {
      setSelectedAudit(null);
      setAnalysesCount(0);
      setHasExportedReport(false);
    }
  };

  useEffect(() => {
    const init = async () => {
      const { access } = getStoredTokens();
      if (!access) {
        setBooting(false);
        return;
      }
      try {
        const me = await api.me();
        setUser(me);
        if (me.is_platform_admin) {
          setActiveTab('platform_admin');
        }
        await loadWorkspaceData(false);
      } catch {
        clearStoredTokens();
      } finally {
        setBooting(false);
      }
    };
    init();
  }, []);

  const handleAuthenticated = async (loggedUser: User, verifyCode?: string) => {
    setUser(loggedUser);
    if (verifyCode) setDemoVerifyCode(verifyCode);
    if (loggedUser.is_platform_admin) {
      setActiveTab('platform_admin');
    } else {
      setActiveTab('questionnaire');
    }
    await loadWorkspaceData(true);
  };

  const handleLogout = () => {
    clearStoredTokens();
    setUser(null);
    setSelectedAudit(null);
    setAiConfig(null);
    setAiModalOpen(false);
  };

  const selectAudit = async (auditId: string) => {
    const [detail, anList] = await Promise.all([
      api.getAudit(auditId),
      api.listAnalyses(auditId).catch(() => []),
    ]);
    setSelectedAudit(detail);
    setExecSummary(detail.executive_summary || '');
    setAnalysesCount(anList.length);
    setHasExportedReport(localStorage.getItem(`urraka_exported_${detail.id}`) === 'true');
    setSelectedControlId(null);
  };

  const refreshSelectedAudit = async () => {
    if (!selectedAudit) return;
    const [detail, auds, t] = await Promise.all([
      api.getAudit(selectedAudit.id),
      api.listAudits(),
      api.getTenant(),
    ]);
    setSelectedAudit(detail);
    setAudits(auds);
    setTenant(t);
  };

  const toggleNewFramework = (code: string) => {
    setNewFrameworks((prev) =>
      prev.includes(code) ? (prev.length > 1 ? prev.filter((c) => c !== code) : prev) : [...prev, code]
    );
  };

  const handleCreateAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await api.createAudit({
        framework_codes: newFrameworks,
        name: newName,
        organization: newOrg || tenant?.name || 'Mi Organización',
        scope: newScope,
        auditor_lead: user?.full_name || '',
      });
      setNewAuditOpen(false);
      setNewName('');
      setNewScope('');
      setSelectedAudit(created);
      setExecSummary('');
      setAnalysesCount(0);
      setHasExportedReport(false);
      const [auds, t] = await Promise.all([api.listAudits(), api.getTenant()]);
      setAudits(auds);
      setTenant(t);
      setActiveTab('questionnaire');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Error creando auditoría');
    }
  };

  const handleDeleteAudit = async (auditId: string) => {
    if (!window.confirm('¿Eliminar esta auditoría y todas sus evidencias?')) return;
    await api.deleteAudit(auditId);
    await loadWorkspaceData(false);
  };

  const handleGenerateSummary = async () => {
    if (!selectedAudit) return;
    setSummaryLoading(true);
    try {
      const res = await api.draftSummaryAI(selectedAudit.id);
      setExecSummary(res.executive_summary);
      await api.updateAudit(selectedAudit.id, { executive_summary: res.executive_summary });
      setToast(`Resumen ejecutivo redactado con ${res.provider_used}`);
      await refreshSelectedAudit();
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Error generando resumen');
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleSaveSummary = async () => {
    if (!selectedAudit) return;
    await api.updateAudit(selectedAudit.id, { executive_summary: execSummary });
    setToast('Resumen ejecutivo guardado.');
    await refreshSelectedAudit();
  };

  const handleExport = async (fmt: 'pdf' | 'docx' | 'markdown') => {
    if (!selectedAudit) return;
    setExporting(fmt);
    try {
      await api.downloadReport(
        selectedAudit.id,
        fmt,
        `Urraka_${selectedAudit.framework_code}_${selectedAudit.name.replace(/\s+/g, '_')}`
      );
      localStorage.setItem(`urraka_exported_${selectedAudit.id}`, 'true');
      setHasExportedReport(true);
      setToast(`Informe ${fmt.toUpperCase()} descargado correctamente (Paso 6 completado).`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Error exportando informe');
    } finally {
      setExporting(null);
    }
  };

  const filteredControls = useMemo(() => {
    if (!selectedAudit?.controls) return [];
    const q = searchQuery.toLowerCase();
    return selectedAudit.controls.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (frameworkFilter !== 'all' && (c.framework_code || selectedAudit.framework_code) !== frameworkFilter)
        return false;
      if (q && !`${c.framework_code} ${c.code} ${c.title} ${c.domain}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [selectedAudit, searchQuery, statusFilter, frameworkFilter]);

  const selectedControl: AuditControl | null = useMemo(() => {
    if (!selectedControlId || !selectedAudit?.controls) return null;
    return selectedAudit.controls.find((c) => c.id === selectedControlId) || null;
  }, [selectedAudit, selectedControlId]);

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-cyan-400">
        <Loader2 className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const aiPillLabel = !aiConfig
    ? 'Nerdix IA (Listo)'
    : aiConfig.mode === 'local'
      ? `Nerdix IA Local (${aiConfig.provider})`
      : aiConfig.mode === 'online'
        ? `Nerdix IA Nube (${aiConfig.provider})`
        : 'Nerdix IA (Integrado)';

  const storageShortLabel: Record<string, string> = {
    saas_cloud: 'En la nube',
    browser_local: 'Solo navegador',
    local_agent: 'En tu PC',
    byos_s3: 'Tu servidor S3',
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/brand/urraka-logo.svg"
              alt="Logo Urraka"
              className="w-10 h-10 rounded-xl border border-slate-800 shadow-md shadow-cyan-500/15"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-white tracking-tight">Urraka</span>
                {user.is_platform_admin ? (
                  <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-violet-200 text-[10px] font-bold uppercase">
                    Operador SuperAdmin
                  </span>
                ) : (
                  tenant && (
                    <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-bold uppercase">
                      {tenant.plan}
                    </span>
                  )
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                {user.is_platform_admin
                  ? `Consola Plataforma Urraka · ${user.full_name} (Zero-Access)`
                  : `${tenant?.name || user.organization} · ${user.full_name} (${CLIENT_ROLE_LABEL[user.role] || user.role})`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => {
                const next = !beginnerMode;
                setBeginnerMode(next);
                localStorage.setItem('urraka_beginner_mode', String(next));
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                beginnerMode
                  ? 'bg-cyan-500/15 border-cyan-400 text-cyan-200'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
              }`}
              title="Activa o desactiva la guía paso a paso y consejos para principiantes"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Ayuda Guiada: {beginnerMode ? 'ON' : 'OFF'}
            </button>

            <button
              onClick={() => setActiveTab('saas')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:border-emerald-400 text-xs font-semibold text-emerald-300 transition"
              title="Elige dónde se guardan tus archivos y gestiona tu privacidad"
            >
              Archivos: {storageShortLabel[storageConfig?.mode || 'saas_cloud'] || 'En la nube'}
            </button>

            <button
              onClick={() => {
                setAiLoginPrompt(false);
                setAiModalOpen(true);
              }}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                aiConfig?.mode === 'local'
                  ? 'bg-amber-500/10 border-amber-500/40 text-amber-200 hover:bg-amber-500/20'
                  : 'bg-slate-800 border-slate-700 text-cyan-300 hover:border-violet-400'
              }`}
            >
              <img src="/brand/nerdix-avatar.svg" alt="Nerdix" className="w-4 h-4 rounded" />
              {aiPillLabel}
            </button>

            <button
              onClick={() => {
                setAccountModalTab('security');
                setAccountModalOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                user.mfa_enabled
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-200 hover:border-cyan-400'
              }`}
              title="Verificación de correo y Doble Factor 2FA"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {user.mfa_enabled ? '2FA Activo' : 'Activar 2FA'}
            </button>

            <button
              onClick={() => {
                setAccountModalTab('support');
                setAccountModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-cyan-300"
              title="Centro de Ayuda y Soporte por correo"
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              Soporte
            </button>

            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          </div>
        </div>
      </header>

      {/* Unverified email banner */}
      {!user.email_verified && (
        <div className="bg-cyan-500/10 border-b border-cyan-500/30 px-4 py-2 text-xs text-cyan-100">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <MailCheck className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>
                <strong>Verifica tu correo ({user.email}):</strong> confirma el código de 6 dígitos enviado al registrarte.
                {demoVerifyCode && (
                  <span className="ml-2 font-mono px-1.5 py-0.5 rounded bg-slate-900 text-amber-300">
                    Código demo: {demoVerifyCode}
                  </span>
                )}
              </span>
            </span>
            <button
              onClick={() => {
                setAccountModalTab('security');
                setAccountModalOpen(true);
              }}
              className="underline font-bold text-cyan-300 hover:text-white"
            >
              Introducir código / Activar 2FA
            </button>
          </div>
        </div>
      )}

      {/* Local AI persistent notice banner */}
      {aiConfig?.mode === 'local' && (
        <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-200">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                <strong>IA Local activa ({aiConfig.endpoint_url || 'sin URL'}):</strong> el servicio IA solo funciona
                mientras tu equipo local esté encendido. Si cambia tu IP dinámica, actualízala aquí.
              </span>
            </span>
            <button
              onClick={() => {
                setAiLoginPrompt(false);
                setAiModalOpen(true);
              }}
              className="underline font-semibold text-amber-300 hover:text-white"
            >
              Cambiar IP / Probar conexión
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="max-w-7xl mx-auto w-full px-4 pt-3">
          <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 text-xs flex justify-between">
            <span>{toast}</span>
            <button onClick={() => setToast('')} className="text-cyan-400 font-bold">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-7xl mx-auto w-full px-4 py-6 flex-1 space-y-6">
        {beginnerMode && activeTab !== 'platform_admin' && (
          <BeginnerGuideBanner
            audit={selectedAudit}
            aiConfig={aiConfig}
            analysesCount={analysesCount}
            hasExportedReport={hasExportedReport}
            onCreateAudit={() => setNewAuditOpen(true)}
            onOpenAI={() => {
              setAiLoginPrompt(false);
              setAiModalOpen(true);
            }}
            onOpenQuestionnaire={() => {
              if (!selectedAudit) {
                setNewAuditOpen(true);
                return;
              }
              setActiveTab('questionnaire');
              setOpenQuestionnaireModal(true);
            }}
            onGoTab={(t) => setActiveTab(t)}
          />
        )}

        {/* Audit switcher & quick actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 border border-slate-800 rounded-2xl p-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedAudit?.id || ''}
              onChange={(e) => e.target.value && selectAudit(e.target.value)}
              className="px-3.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm font-semibold text-white min-w-[260px]"
            >
              {audits.length === 0 && <option value="">Sin auditorías todavía</option>}
              {audits.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.framework_code}] {a.name} ({a.stats?.compliance_rate ?? 0}%)
                </option>
              ))}
            </select>

            {!readOnly && (
              <button
                onClick={() => setNewAuditOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold transition"
              >
                <FolderPlus className="w-4 h-4" />
                Nueva auditoría
              </button>
            )}

            {selectedAudit && !readOnly && (
              <button
                onClick={() => handleDeleteAudit(selectedAudit.id)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-red-500/20 text-red-400"
                title="Eliminar auditoría actual"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Navigation Tabs */}
          <div className="flex flex-wrap gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
            {[
              ...(user.is_platform_admin
                ? [{ id: 'platform_admin' as const, label: 'Panel Operador Urraka', icon: Crown }]
                : []),
              { id: 'questionnaire' as const, label: '1. Test Rápido y Fallos', icon: ClipboardCheck },
              { id: 'controls' as const, label: '2. Tareas y Pruebas', icon: ShieldCheck },
              { id: 'analyzer' as const, label: '3. Leer Archivos Grandes', icon: FileSearch },
              { id: 'shield' as const, label: '4. Correos, Red y Servidores', icon: Radar },
              { id: 'osint' as const, label: '5. Investigar Dominio (OSINT)', icon: Globe },
              { id: 'vulns' as const, label: '6. Vulnerabilidades', icon: Bug },
              { id: 'reports' as const, label: '7. Descargar Informe', icon: FileText },
              { id: 'saas' as const, label: 'Plan, Privacidad y Equipo', icon: Building2 },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === t.id
                    ? t.id === 'platform_admin'
                      ? 'bg-violet-500 text-white'
                      : 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <t.icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Empty state when no audits */}
        {!selectedAudit && activeTab !== 'saas' && activeTab !== 'shield' && activeTab !== 'osint' && activeTab !== 'vulns' && activeTab !== 'platform_admin' ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center space-y-4">
            <ShieldCheck className="w-12 h-12 text-cyan-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">Crea tu primera auditoría normativa</h2>
            <p className="text-sm text-slate-400 max-w-xl mx-auto">
              Selecciona ENS (RD 311/2022), ISO/IEC 27001:2022, RGPD/LOPDGDD o Directiva NIS2 para cargar automáticamente
              todos los controles, recopilar evidencias con SHA-256 y generar informes ejecutivos con IA.
            </p>
            {!readOnly && (
              <button
                onClick={() => setNewAuditOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm"
              >
                Crear primera auditoría
              </button>
            )}
          </div>
        ) : (
          <>
            {/* KPI Bar when an audit is selected */}
            {selectedAudit && activeTab !== 'saas' && activeTab !== 'shield' && activeTab !== 'osint' && activeTab !== 'vulns' && activeTab !== 'platform_admin' && (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Nivel de Cumplimiento</div>
                  <div className="text-2xl font-extrabold text-cyan-400">{selectedAudit.stats.compliance_rate}%</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Nota Media (0 a 5)</div>
                  <div className="text-2xl font-extrabold text-white">{selectedAudit.stats.avg_maturity} / 5</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Bien / A medias</div>
                  <div className="text-2xl font-extrabold text-emerald-400">
                    {selectedAudit.stats.compliant} / {selectedAudit.stats.partial}
                  </div>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Fallos por corregir</div>
                  <div className="text-2xl font-extrabold text-red-400">{selectedAudit.stats.non_compliant}</div>
                </div>
                <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-[11px] text-slate-400">Pruebas subidas</div>
                  <div className="text-2xl font-extrabold text-amber-300">{selectedAudit.stats.evidence_count}</div>
                </div>
              </div>
            )}

            {/* TAB 0: GUIDED QUESTIONNAIRE & PER-FRAMEWORK GAP ANALYSIS */}
            {activeTab === 'questionnaire' && selectedAudit && (
              <QuestionnaireTab
                audit={selectedAudit}
                beginnerMode={beginnerMode}
                readOnly={readOnly}
                autoOpenModal={openQuestionnaireModal}
                onModalHandled={() => setOpenQuestionnaireModal(false)}
                onUpdated={refreshSelectedAudit}
                onJumpToControl={(ctrlId) => {
                  setSelectedControlId(ctrlId);
                  setActiveTab('controls');
                }}
              />
            )}

            {/* TAB 1: CONTROLS & EVIDENCES */}
            {activeTab === 'controls' && selectedAudit && (
              <div className="grid lg:grid-cols-12 gap-6 items-start">
                <div className={`${selectedControl ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
                  {/* Search & Filter */}
                  <div className="flex flex-wrap gap-3">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar control por normativa, código, título o dominio..."
                        className="w-full pl-9 pr-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                      />
                    </div>
                    {selectedAudit.framework_codes && selectedAudit.framework_codes.length > 1 && (
                      <select
                        value={frameworkFilter}
                        onChange={(e) => setFrameworkFilter(e.target.value)}
                        className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                      >
                        <option value="all">Todas las normativas</option>
                        {selectedAudit.framework_codes.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
                    >
                      <option value="all">Todos los estados</option>
                      <option value="pending">Pendientes</option>
                      <option value="compliant">Conformes</option>
                      <option value="partial">Parciales</option>
                      <option value="non_compliant">No conformes</option>
                    </select>
                  </div>

                  {/* Controls list */}
                  <div className="space-y-2.5">
                    {filteredControls.map((ctrl) => (
                      <button
                        key={ctrl.id}
                        type="button"
                        onClick={() => setSelectedControlId(ctrl.id)}
                        className={`w-full text-left p-4 rounded-xl border transition ${
                          selectedControlId === ctrl.id
                            ? 'bg-cyan-500/10 border-cyan-400'
                            : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {ctrl.framework_code && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 font-mono text-[10px] font-bold text-violet-300">
                                {ctrl.framework_code}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 font-mono text-xs font-bold text-cyan-300">
                              {ctrl.code}
                            </span>
                            <span className="text-sm font-bold text-white">{ctrl.title}</span>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                              STATUS_BADGE[ctrl.status]
                            }`}
                          >
                            {STATUS_TEXT[ctrl.status]}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-slate-400">
                          <span>{ctrl.domain}</span>
                          <span>
                            Madurez {ctrl.maturity_level}/5 · {ctrl.evidences.length} evidencia(s) · Criticidad:{' '}
                            <strong className="uppercase text-slate-300">{ctrl.criticality}</strong>
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedControl && (
                  <div className="lg:col-span-5">
                    <ControlDrawer
                      control={selectedControl}
                      storageConfig={storageConfig}
                      beginnerMode={beginnerMode}
                      readOnly={readOnly}
                      onClose={() => setSelectedControlId(null)}
                      onUpdated={refreshSelectedAudit}
                    />
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: MASSIVE DOCUMENT ANALYZER */}
            {activeTab === 'analyzer' && selectedAudit && (
              <MassiveAnalyzerTab
                auditId={selectedAudit.id}
                storageConfig={storageConfig}
                readOnly={readOnly}
                onApplied={refreshSelectedAudit}
                onAnalysisCountChange={setAnalysesCount}
              />
            )}

            {/* TAB 2B: DEFENSIVE TECH AUDIT & EMAIL ANTI-PHISHING SHIELD */}
            {activeTab === 'shield' && (
              <SecurityShieldTab
                auditId={selectedAudit?.id || null}
                storageConfig={storageConfig}
                readOnly={readOnly}
              />
            )}

            {/* TAB 2C: PASSIVE OSINT PUBLIC DOMAIN ASSISTANT */}
            {activeTab === 'osint' && (
              <OsintDomainTab
                auditId={selectedAudit?.id || null}
                readOnly={readOnly}
              />
            )}

            {/* TAB 2D: VULNERABILITY MANAGER */}
            {activeTab === 'vulns' && (
              <VulnerabilityManagerTab
                auditId={selectedAudit?.id || null}
                readOnly={readOnly}
              />
            )}

            {/* TAB 3: REPORTS & AI EXECUTIVE SUMMARY */}
            {activeTab === 'reports' && selectedAudit && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-white">Generador de Informes de Cumplimiento con IA</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Incluye KPIs por dominio, detalle de controles, evidencias con firma SHA-256, imágenes incrustadas y
                      resultados del analizador masivo.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleExport('pdf')}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                    >
                      {exporting === 'pdf' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      Informe PDF
                    </button>
                    <button
                      onClick={() => handleExport('docx')}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold"
                    >
                      {exporting === 'docx' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      Word (.docx)
                    </button>
                    <button
                      onClick={() => handleExport('markdown')}
                      disabled={exporting !== null}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                    >
                      <Download className="w-4 h-4" />
                      Markdown (.md)
                    </button>
                  </div>
                </div>

                <div className="space-y-3 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Resumen Ejecutivo del Informe
                    </label>
                    {!readOnly && (
                      <button
                        onClick={handleGenerateSummary}
                        disabled={summaryLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-semibold"
                      >
                        {summaryLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                        Generar Resumen Ejecutivo con Nerdix
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={8}
                    disabled={readOnly}
                    value={execSummary}
                    onChange={(e) => setExecSummary(e.target.value)}
                    placeholder="Pulsa 'Generar Resumen Ejecutivo con IA' o redacta tus conclusiones aquí..."
                    className="w-full p-4 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 leading-relaxed"
                  />

                  {!readOnly && (
                    <button
                      onClick={handleSaveSummary}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                    >
                      Guardar resumen ejecutivo
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: SAAS MULTI-TENANT WORKSPACE, BILLING, BYOS & RGPD */}
            {activeTab === 'saas' && (
              <SaaSWorkspaceTab
                user={user}
                tenant={tenant}
                storageConfig={storageConfig}
                onTenantUpdated={setTenant}
                onStorageUpdated={setStorageConfig}
                onAccountErased={handleLogout}
              />
            )}

            {/* TAB 5: PLATFORM SUPERADMIN (ZERO-ACCESS PRIVACY WALL) */}
            {activeTab === 'platform_admin' && user.is_platform_admin && <PlatformAdminTab />}
          </>
        )}
      </main>

      {/* New Audit Modal */}
      {newAuditOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAudit}
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4"
          >
            <h2 className="text-lg font-bold text-white">Nueva Auditoría Normativa</h2>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Normativas a auditar (puedes seleccionar una o varias a la vez)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {frameworks.map((fw) => {
                  const checked = newFrameworks.includes(fw.code);
                  return (
                    <button
                      key={fw.code}
                      type="button"
                      onClick={() => toggleNewFramework(fw.code)}
                      className={`p-3 rounded-xl border text-left transition ${
                        checked
                          ? 'bg-cyan-500/15 border-cyan-400 text-white'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-cyan-300">{fw.code}</span>
                        <span className="text-[10px] text-slate-400">{fw.control_count} controles</span>
                      </div>
                      <div className="text-xs font-semibold mt-0.5 truncate">{fw.name}</div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5">
                Seleccionadas: <strong className="text-cyan-300">{newFrameworks.join(' + ')}</strong>
              </p>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Nombre del proyecto</label>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Ej. Auditoría ENS 2026 - Sede Central"
                className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Organización auditada</label>
              <input
                required
                value={newOrg}
                onChange={(e) => setNewOrg(e.target.value)}
                placeholder="Ej. Acme España SA"
                className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Alcance</label>
              <textarea
                rows={2}
                value={newScope}
                onChange={(e) => setNewScope(e.target.value)}
                placeholder="Sistemas críticos, CPD, red corporativa y dispositivos móviles..."
                className="w-full px-3 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewAuditOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
              >
                Crear auditoría
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BYOAI Modal (Local + Online + Dynamic IP login prompt) */}
      <AIConnectionModal
        open={aiModalOpen}
        isLoginPrompt={aiLoginPrompt}
        currentConfig={aiConfig}
        onClose={() => setAiModalOpen(false)}
        onSaved={(cfg) => {
          setAiConfig(cfg);
          setToast(
            cfg.mode === 'local'
              ? `IA Local (${cfg.provider}) guardada. Recuerda mantenerla encendida.`
              : `Configuración de IA (${cfg.provider}) actualizada.`
          );
        }}
      />
      {/* Account Security (Email Verification + 2FA QR) & Help/Support Modal */}
      <AccountSecurityAndSupportModal
        open={accountModalOpen}
        initialTab={accountModalTab}
        user={user}
        demoVerifyCode={demoVerifyCode}
        onClose={() => setAccountModalOpen(false)}
        onUserUpdated={setUser}
        onDemoCodeReceived={setDemoVerifyCode}
      />
    </div>
  );
}

export default App;
