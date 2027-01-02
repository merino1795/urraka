import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Building2,
  Check,
  ChevronRight,
  ClipboardCheck,
  Command,
  Crown,
  Download,
  FileSearch,
  FileText,
  FolderPlus,
  Globe,
  GraduationCap,
  HardDrive,
  LifeBuoy,
  Loader2,
  LogOut,
  MailCheck,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radar,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserCog,
  X,
} from 'lucide-react';
import { api, clearStoredTokens, tryRestoreSession } from './api';
import { AccountSecurityAndSupportModal } from './components/AccountSecurityAndSupportModal';
import { AIConnectionModal } from './components/AIConnectionModal';
import { AuthScreen } from './components/AuthScreen';
import { BeginnerGuideBanner } from './components/BeginnerGuideBanner';
import { ControlDrawer } from './components/ControlDrawer';
import { MassiveAnalyzerTab } from './components/MassiveAnalyzerTab';
import { OsintDomainTab } from './components/OsintDomainTab';
import { PlatformAdminTab } from './components/PlatformAdminTab';
import { QuestionnaireTab } from './components/QuestionnaireTab';
import { ReportsTab } from './components/ReportsTab';
import { SaaSWorkspaceTab } from './components/SaaSWorkspaceTab';
import { SecurityShieldTab } from './components/SecurityShieldTab';
import { VulnerabilityManagerTab } from './components/VulnerabilityManagerTab';
import { CommandPalette, type CommandItem } from './components/ui/CommandPalette';
import { ComplianceRing, useAnimatedNumber } from './components/ui/ComplianceRing';
import { DynamicBackdrop } from './components/ui/DynamicBackdrop';
import type {
  AuditControl,
  AuditProject,
  Framework,
  Tenant,
  TenantStorageConfig,
  User,
  UserAIConfig,
} from './types';

type ActiveTab =
  | 'questionnaire'
  | 'controls'
  | 'analyzer'
  | 'shield'
  | 'osint'
  | 'vulns'
  | 'reports'
  | 'saas'
  | 'platform_admin';

function isDirectLocalEndpoint(url: string): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return true;
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) return true;
  } catch {
    return false;
  }
  return false;
}

function isRunningLocally(): boolean {
  const host = window.location.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local')) return true;
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host);
}

function shouldPromptAiOnLogin(cfg: UserAIConfig): boolean {
  // 1. Never configured yet -> ask once
  if (cfg.last_status === 'unverified') return true;
  // 2. Builtin or Online already configured -> do NOT prompt on login
  if (cfg.mode === 'builtin' || cfg.mode === 'online') return false;
  // 3. Local AI: skip prompt when both Urraka and the AI server are running locally (localhost/LAN)
  if (cfg.mode === 'local') {
    if (isRunningLocally() && isDirectLocalEndpoint(cfg.endpoint_url)) {
      return false;
    }
    return true;
  }
  return false;
}

const TAB_ORDER: ActiveTab[] = [
  'platform_admin',
  'questionnaire',
  'controls',
  'analyzer',
  'shield',
  'osint',
  'vulns',
  'reports',
  'saas',
];

const CLIENT_ROLE_LABEL: Record<string, string> = {
  owner: 'Responsable',
  admin: 'Admin Empresa',
  dpo: 'DPO',
  auditor: 'Auditor',
  viewer: 'Solo Lectura',
};

const STATUS_BADGE: Record<string, string> = {
  compliant: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30',
  partial: 'bg-amber-500/12 text-amber-300 border-amber-500/30',
  non_compliant: 'bg-red-500/12 text-red-300 border-red-500/30',
  pending: 'bg-surface-2 text-slate-400 border-line-subtle',
  not_applicable: 'bg-surface-1 text-slate-500 border-line-subtle',
};

const STATUS_BAR: Record<string, string> = {
  compliant: 'bg-emerald-400',
  partial: 'bg-amber-400',
  non_compliant: 'bg-red-400',
  pending: 'bg-slate-600',
  not_applicable: 'bg-slate-700',
};

const STATUS_TEXT: Record<string, string> = {
  compliant: 'Conforme',
  partial: 'Parcial',
  non_compliant: 'No conforme',
  pending: 'Pendiente',
  not_applicable: 'No aplica',
};

const CRITICALITY_BADGE: Record<string, string> = {
  critical: 'text-red-300 bg-red-500/10 border-red-500/25',
  high: 'text-orange-300 bg-orange-500/10 border-orange-500/25',
  medium: 'text-amber-300 bg-amber-500/10 border-amber-500/25',
  low: 'text-slate-400 bg-surface-2 border-line-subtle',
};

const TAB_META: Record<ActiveTab, { title: string; subtitle: string; section: string }> = {
  platform_admin: {
    title: 'Consola de Operador',
    subtitle: 'Supervisión global Zero-Access de tenants, licencias y soporte',
    section: 'Operación',
  },
  questionnaire: {
    title: 'Test Rápido y Brechas',
    subtitle: 'Diagnóstico guiado por normativa y priorización automática de hallazgos',
    section: 'Cumplimiento',
  },
  controls: {
    title: 'Controles y Evidencias',
    subtitle: 'Evaluación técnica por control con cadena de custodia SHA-256',
    section: 'Cumplimiento',
  },
  analyzer: {
    title: 'Analizador Masivo',
    subtitle: 'Lectura streaming O(1) de volcados documentales con anonimización PII',
    section: 'Cumplimiento',
  },
  shield: {
    title: 'Escudo Correo, Red y Servidores',
    subtitle: 'Análisis anti-phishing, inventario defensivo y hardening automatizado',
    section: 'Seguridad Defensiva',
  },
  osint: {
    title: 'Inteligencia de Dominio (OSINT)',
    subtitle: 'Reconocimiento pasivo de superficie pública, DNS, TLS y exposición',
    section: 'Seguridad Defensiva',
  },
  vulns: {
    title: 'Gestor de Vulnerabilidades',
    subtitle: 'Registro priorizado P1–P4 con planes de remediación asistidos por Nerdix',
    section: 'Seguridad Defensiva',
  },
  reports: {
    title: 'Informes Ejecutivos',
    subtitle: 'Generación de entregables PDF, Word (.docx) y Markdown con firma de evidencias',
    section: 'Entregables',
  },
  saas: {
    title: 'Workspace, Privacidad y Equipo',
    subtitle: 'Soberanía de almacenamiento, facturación, roles RBAC y cumplimiento RGPD',
    section: 'Entregables',
  },
};

const AnimatedStat: React.FC<{ value: number; decimals?: number; suffix?: string }> = ({
  value,
  decimals = 0,
  suffix = '',
}) => {
  const animated = useAnimatedNumber(value, 950, decimals);
  return (
    <span className="tabular-nums">
      {decimals > 0 ? animated.toFixed(decimals) : animated}
      {suffix}
    </span>
  );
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
  const [displayedTab, setDisplayedTab] = useState<ActiveTab>('questionnaire');
  const [transitionPhase, setTransitionPhase] = useState<'idle' | 'exiting' | 'entering'>('idle');
  const [transitionDir, setTransitionDir] = useState<1 | -1>(1);
  const exitTimerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);

  // Sliding sidebar indicator refs & rect
  const desktopNavRef = useRef<HTMLElement | null>(null);
  const stageAnchorRef = useRef<HTMLDivElement | null>(null);
  const desktopItemRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const [pillStyle, setPillStyle] = useState<{ top: number; height: number; ready: boolean }>({
    top: 0,
    height: 36,
    ready: false,
  });

  const setTabImmediate = useCallback((next: ActiveTab) => {
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    if (enterTimerRef.current) window.clearTimeout(enterTimerRef.current);
    setActiveTab(next);
    setDisplayedTab(next);
    setTransitionPhase('idle');
  }, []);

  const navigateToTab = useCallback(
    (next: ActiveTab) => {
      if (next === activeTab && next === displayedTab) return;
      const fromIdx = TAB_ORDER.indexOf(displayedTab);
      const toIdx = TAB_ORDER.indexOf(next);
      const dir: 1 | -1 = toIdx >= fromIdx ? 1 : -1;

      setActiveTab(next);
      setTransitionDir(dir);

      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
      if (enterTimerRef.current) window.clearTimeout(enterTimerRef.current);

      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        setDisplayedTab(next);
        setTransitionPhase('idle');
        return;
      }

      setTransitionPhase('exiting');
      exitTimerRef.current = window.setTimeout(() => {
        setDisplayedTab(next);
        setTransitionPhase('entering');
        if (window.scrollY > 140) {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        enterTimerRef.current = window.setTimeout(() => {
          setTransitionPhase('idle');
        }, 600);
      }, 320);
    },
    [activeTab, displayedTab]
  );

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
      if (enterTimerRef.current) window.clearTimeout(enterTimerRef.current);
    };
  }, []);
  const [openQuestionnaireModal, setOpenQuestionnaireModal] = useState(false);
  const [beginnerMode, setBeginnerMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('urraka_beginner_mode');
    return saved === null ? true : saved === 'true';
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('urraka_sidebar_collapsed') === 'true';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [frameworkFilter, setFrameworkFilter] = useState<string>('all');

  // BYOAI & Sovereign Storage state
  const [aiConfig, setAiConfig] = useState<UserAIConfig | null>(null);
  const [storageConfig, setStorageConfig] = useState<TenantStorageConfig | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiLoginPrompt, setAiLoginPrompt] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<'profile' | 'security' | 'support'>('profile');
  const [demoVerifyCode, setDemoVerifyCode] = useState('');

  // New audit modal
  const [newAuditOpen, setNewAuditOpen] = useState(false);
  const [newFrameworks, setNewFrameworks] = useState<string[]>(['ENS']);
  const [newName, setNewName] = useState('');
  const [newOrg, setNewOrg] = useState('');
  const [newScope, setNewScope] = useState('');

  // Report summary & Beginner progress tracking
  const [execSummary, setExecSummary] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [analysesCount, setAnalysesCount] = useState(0);
  const [hasExportedReport, setHasExportedReport] = useState(false);
  const [toast, setToast] = useState('');

  const readOnly = user?.role === 'viewer';

  // Auto-dismiss toast after 6s
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // Global keyboard shortcuts: Ctrl+K / Cmd+K for Command Palette, Esc for new audit modal
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        if (newAuditOpen) setNewAuditOpen(false);
        if (mobileNavOpen) setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, newAuditOpen, mobileNavOpen]);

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

    if (isFreshLogin && shouldPromptAiOnLogin(cfg)) {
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
      // If opening a password reset link from email, show AuthScreen directly
      const hasResetToken = new URLSearchParams(window.location.search).has('reset_token');
      if (hasResetToken) {
        setBooting(false);
        return;
      }
      const restored = await tryRestoreSession();
      if (!restored) {
        setBooting(false);
        return;
      }
      try {
        const me = await api.me();
        setUser(me);
        if (me.is_platform_admin) {
          setTabImmediate('platform_admin');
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
      setTabImmediate('platform_admin');
    } else {
      setTabImmediate('questionnaire');
    }
    await loadWorkspaceData(true);
  };

  const handleLogout = () => {
    void api.logout().catch(() => clearStoredTokens());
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
      navigateToTab('questionnaire');
      setToast(`Auditoría "${created.name}" creada con ${created.controls?.length || 0} controles.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Error creando auditoría');
    }
  };

  const handleDeleteAudit = async (auditId: string) => {
    if (!window.confirm('¿Eliminar esta auditoría y todas sus evidencias?')) return;
    await api.deleteAudit(auditId);
    await loadWorkspaceData(false);
    setToast('Auditoría eliminada.');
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
      setToast(`Informe ${fmt.toUpperCase()} descargado correctamente.`);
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

  const navSections = useMemo(() => {
    const sections: {
      label: string;
      items: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }[];
    }[] = [];

    if (user?.is_platform_admin) {
      sections.push({
        label: 'Operación',
        items: [{ id: 'platform_admin', label: 'Panel Operador', icon: Crown, badge: 'ADMIN' }],
      });
    }

    sections.push(
      {
        label: 'Cumplimiento',
        items: [
          {
            id: 'questionnaire',
            label: 'Test y Brechas',
            icon: ClipboardCheck,
            badge: selectedAudit ? `${selectedAudit.stats.compliance_rate}%` : undefined,
          },
          {
            id: 'controls',
            label: 'Controles y Pruebas',
            icon: ShieldCheck,
            badge: selectedAudit?.controls ? `${selectedAudit.controls.length}` : undefined,
          },
          {
            id: 'analyzer',
            label: 'Analizador Masivo',
            icon: FileSearch,
            badge: analysesCount > 0 ? `${analysesCount}` : undefined,
          },
        ],
      },
      {
        label: 'Seguridad Defensiva',
        items: [
          { id: 'shield', label: 'Correo, Red y Config', icon: Radar },
          { id: 'osint', label: 'OSINT Dominio', icon: Globe },
          { id: 'vulns', label: 'Vulnerabilidades', icon: Bug },
        ],
      },
      {
        label: 'Entregables y Cuenta',
        items: [
          { id: 'reports', label: 'Informes Finales', icon: FileText },
          { id: 'saas', label: 'Workspace y Privacidad', icon: Building2 },
        ],
      }
    );
    return sections;
  }, [user?.is_platform_admin, selectedAudit, analysesCount]);

  const commandItems = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];
    navSections.forEach((sec) => {
      sec.items.forEach((item) => {
        list.push({
          id: `nav-${item.id}`,
          group: 'Módulos',
          label: item.label,
          description: TAB_META[item.id].subtitle,
          icon: item.icon,
          badge: item.badge,
          onSelect: () => navigateToTab(item.id),
        });
      });
    });

    if (!readOnly) {
      list.push({
        id: 'act-new-audit',
        group: 'Acciones rápidas',
        label: 'Nueva auditoría normativa',
        description: 'Crear un proyecto ENS, ISO 27001, RGPD o NIS2',
        icon: FolderPlus,
        onSelect: () => setNewAuditOpen(true),
      });
    }

    list.push(
      {
        id: 'act-nerdix',
        group: 'Acciones rápidas',
        label: 'Configurar Nerdix IA',
        description: 'Conectar Ollama / LM Studio local o proveedor en la nube',
        icon: Sparkles,
        onSelect: () => {
          setAiLoginPrompt(false);
          setAiModalOpen(true);
        },
      },
      {
        id: 'act-guide',
        group: 'Acciones rápidas',
        label: beginnerMode ? 'Ocultar Ayuda Guiada' : 'Activar Ayuda Guiada',
        description: 'Checklist interactiva de 6 pasos para completar la auditoría',
        icon: GraduationCap,
        onSelect: () => {
          const next = !beginnerMode;
          setBeginnerMode(next);
          localStorage.setItem('urraka_beginner_mode', String(next));
        },
      },
      {
        id: 'act-profile',
        group: 'Acciones rápidas',
        label: 'Editar mi perfil y contraseña',
        description: 'Cambiar nombre, foto de perfil, empresa o contraseña',
        icon: UserCog,
        onSelect: () => {
          setAccountModalTab('profile');
          setAccountModalOpen(true);
        },
      },
      {
        id: 'act-security',
        group: 'Acciones rápidas',
        label: 'Seguridad de cuenta y 2FA',
        description: 'Verificar correo electrónico y configurar doble factor TOTP',
        icon: Smartphone,
        onSelect: () => {
          setAccountModalTab('security');
          setAccountModalOpen(true);
        },
      },
      {
        id: 'act-support',
        group: 'Acciones rápidas',
        label: 'Centro de Soporte',
        description: 'Abrir ticket técnico o consultar SLA',
        icon: LifeBuoy,
        onSelect: () => {
          setAccountModalTab('support');
          setAccountModalOpen(true);
        },
      }
    );

    audits.forEach((a) => {
      list.push({
        id: `audit-${a.id}`,
        group: 'Cambiar auditoría',
        label: a.name,
        description: `${a.framework_code} · ${a.organization}`,
        icon: ShieldCheck,
        badge: `${a.stats?.compliance_rate ?? 0}%`,
        onSelect: () => {
          selectAudit(a.id);
        },
      });
    });

    return list;
  }, [navSections, readOnly, beginnerMode, audits, navigateToTab]);

  // Keep the desktop sidebar active pill precisely aligned to the active nav button
  useLayoutEffect(() => {
    if (!user) return;
    const navEl = desktopNavRef.current;
    const btnEl = desktopItemRefs.current[activeTab];
    if (!navEl || !btnEl) return;
    const navRect = navEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    setPillStyle({
      top: btnRect.top - navRect.top + navEl.scrollTop,
      height: btnRect.height,
      ready: true,
    });
  }, [activeTab, sidebarCollapsed, user, navSections, selectedAudit?.id]);

  if (booting) {
    return (
      <div className="relative min-h-screen flex flex-col items-center justify-center gap-4 text-slate-300">
        <DynamicBackdrop variant="auth" />
        <img
          src="/brand/urraka-shield.svg"
          alt="Urraka"
          className="relative z-10 w-16 h-[76px] object-contain drop-shadow-[0_8px_22px_rgba(34,211,238,0.2)] animate-reveal-fade"
        />
        <div className="relative z-10 flex items-center gap-2 text-xs font-mono text-slate-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
          <span>Inicializando entorno cifrado...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const aiPillLabel = !aiConfig
    ? 'Nerdix Integrado'
    : aiConfig.mode === 'local'
      ? `Local · ${aiConfig.provider}`
      : aiConfig.mode === 'online'
        ? `Nube · ${aiConfig.provider}`
        : 'Nerdix Integrado';

  const storageShortLabel: Record<string, string> = {
    saas_cloud: 'Nube SaaS',
    browser_local: 'Solo navegador',
    local_agent: 'Agente PC',
    byos_s3: 'S3 Propio',
  };

  const userInitials = user.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const showAuditKPIs =
    Boolean(selectedAudit) &&
    displayedTab !== 'saas' &&
    displayedTab !== 'shield' &&
    displayedTab !== 'osint' &&
    displayedTab !== 'vulns' &&
    displayedTab !== 'platform_admin';

  const totalControlsCount = selectedAudit
    ? Math.max(
        1,
        selectedAudit.stats.compliant +
          selectedAudit.stats.partial +
          selectedAudit.stats.non_compliant +
          (selectedAudit.controls?.filter((c) => c.status === 'pending').length || 0)
      )
    : 1;

  const sidebarContent = (isMobile = false) => {
    const collapsed = !isMobile && sidebarCollapsed;
    return (
      <div className="sidebar-shell flex flex-col h-full select-none">
        {/* Brand header (prominent pure shield emblem, no dark square box) */}
        <div className={`px-4 py-4 flex items-center ${collapsed ? 'justify-center' : 'justify-between gap-2'}`}>
          <div className={`flex ${collapsed ? 'items-center' : 'items-start'} gap-3 min-w-0`}>
            <img
              src="/brand/urraka-shield.svg"
              alt="Logo Urraka"
              className={`${
                collapsed ? 'w-11 h-[52px]' : 'w-[62px] h-[74px]'
              } object-contain shrink-0 drop-shadow-[0_6px_18px_rgba(34,211,238,0.18)] transition-all duration-300`}
            />
            {!collapsed && (
              <div className="min-w-0 flex flex-col mt-[27px]">
                <span className="font-display font-extrabold text-xl text-white tracking-tight leading-none">
                  Urraka
                </span>
                <div className="mt-1.5">
                  {user.is_platform_admin ? (
                    <span className="inline-flex px-1.5 py-0.5 -ml-1.5 rounded-md bg-violet-500/15 text-violet-300 font-mono text-[9px] font-semibold uppercase tracking-wider">
                      OPS · SuperAdmin
                    </span>
                  ) : (
                    tenant && (
                      <span className="inline-flex px-1.5 py-0.5 -ml-1.5 rounded-md bg-white/[0.07] text-slate-300 font-mono text-[9px] font-semibold uppercase tracking-wider">
                        {tenant.plan}
                      </span>
                    )
                  )}
                </div>
              </div>
            )}
          </div>

          {!isMobile && !collapsed && (
            <button
              type="button"
              onClick={() => {
                setSidebarCollapsed(true);
                localStorage.setItem('urraka_sidebar_collapsed', 'true');
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/[0.05] transition-colors"
              title="Colapsar barra lateral"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Audit Switcher floating card inside Sidebar */}
        {!collapsed ? (
          <div className="px-3 pb-3">
            <div className="p-2.5 rounded-xl bg-white/[0.025] space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[10px] font-mono uppercase tracking-[0.12em] text-slate-500">
                  Proyecto activo
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewAuditOpen(true);
                      setMobileNavOpen(false);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:text-cyan-200 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    Nueva
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedAudit?.id || ''}
                  onChange={(e) => e.target.value && selectAudit(e.target.value)}
                  className="field-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-xs font-medium truncate"
                >
                  {audits.length === 0 && <option value="">Sin auditorías</option>}
                  {audits.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.framework_code}
                    </option>
                  ))}
                </select>
                {selectedAudit && !readOnly && (
                  <button
                    type="button"
                    onClick={() => handleDeleteAudit(selectedAudit.id)}
                    className="p-1.5 rounded-lg bg-white/[0.04] text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    title="Eliminar auditoría actual"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {selectedAudit && (
                <div className="space-y-1.5 pt-0.5 px-0.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span className="truncate pr-2">{selectedAudit.framework_code}</span>
                    <span className="tabular-nums text-slate-200">{selectedAudit.stats.compliance_rate}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-700 ease-spring"
                      style={{ width: `${Math.min(100, selectedAudit.stats.compliance_rate)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="py-2 flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSidebarCollapsed(false);
                localStorage.setItem('urraka_sidebar_collapsed', 'false');
              }}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] transition-colors"
              title="Expandir barra lateral"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            {!readOnly && (
              <button
                type="button"
                onClick={() => setNewAuditOpen(true)}
                className="p-2 rounded-lg bg-white/[0.05] text-accent hover:bg-white/[0.09] transition-colors"
                title="Nueva auditoría"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Navigation sections */}
        <nav
          ref={isMobile ? undefined : desktopNavRef}
          className="relative flex-1 overflow-y-auto px-3 py-2 space-y-5"
        >
          {/* Shared-element sliding active pill (desktop) */}
          {!isMobile && pillStyle.ready && (
            <div
              aria-hidden="true"
              className="sidebar-active-pill"
              style={
                {
                  transform: `translate3d(0, ${pillStyle.top}px, 0)`,
                  height: `${pillStyle.height}px`,
                  '--pill-accent': activeTab === 'platform_admin' ? '#a78bfa' : '#22d3ee',
                } as React.CSSProperties
              }
            />
          )}
          {navSections.map((sec) => (
            <div key={sec.label} className="space-y-1">
              {!collapsed && (
                <div className="px-2.5 pb-1 text-[10px] font-mono uppercase tracking-[0.12em] text-slate-500/90">
                  {sec.label}
                </div>
              )}
              {sec.items.map((item) => {
                const active = activeTab === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    ref={
                      isMobile
                        ? undefined
                        : (el) => {
                            desktopItemRefs.current[item.id] = el;
                          }
                    }
                    type="button"
                    onClick={() => {
                      navigateToTab(item.id);
                      if (isMobile) setMobileNavOpen(false);
                    }}
                    title={collapsed ? item.label : undefined}
                    className={`group relative z-10 w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'justify-between px-2.5'
                    } py-2 rounded-xl text-xs font-medium transition-colors duration-300 ${
                      active
                        ? isMobile
                          ? 'bg-white/[0.08] text-white'
                          : 'text-white'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.035]'
                    }`}
                  >
                    {isMobile && active && (
                      <span
                        className={`absolute left-0 top-2 bottom-2 w-[2.5px] rounded-r-full ${
                          item.id === 'platform_admin' ? 'bg-violet-400' : 'bg-accent'
                        }`}
                      />
                    )}
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-colors duration-300 ${
                          active
                            ? item.id === 'platform_admin'
                              ? 'text-violet-300'
                              : 'text-accent'
                            : 'text-slate-500 group-hover:text-slate-300'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!collapsed && item.badge && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] tabular-nums ${
                          active ? 'bg-black/35 text-slate-200' : 'text-slate-500'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Nerdix + User footer (soft container, zero harsh top border) */}
        <div className="p-3 space-y-2">
          <button
            type="button"
            onClick={() => {
              setAiLoginPrompt(false);
              setAiModalOpen(true);
              if (isMobile) setMobileNavOpen(false);
            }}
            title="Configurar motor IA Nerdix"
            className={`w-full flex items-center ${
              collapsed ? 'justify-center p-2' : 'justify-between px-3 py-2.5'
            } rounded-xl bg-white/[0.03] hover:bg-white/[0.06] transition-all duration-300`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <img src="/brand/nerdix-avatar.svg" alt="Nerdix" className="w-6 h-6 rounded-md" />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#0A0E15] ${
                    aiConfig?.mode === 'local' ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                />
              </div>
              {!collapsed && (
                <div className="text-left min-w-0">
                  <div className="text-[11px] font-semibold text-slate-200 truncate">Nerdix IA</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">{aiPillLabel}</div>
                </div>
              )}
            </div>
            {!collapsed && <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />}
          </button>

          {/* Company + User account block */}
          <div className={`rounded-xl ${collapsed ? 'py-1' : 'p-2.5 bg-white/[0.025] space-y-2.5'}`}>
            {!collapsed && (
              <div className="flex items-center gap-2 px-0.5 min-w-0">
                <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <div className="min-w-0 flex items-baseline gap-1.5">
                  <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-slate-500 shrink-0">
                    {user.is_platform_admin ? 'Consola' : 'Empresa'}
                  </span>
                  <span className="text-xs font-semibold text-slate-200 truncate">
                    {user.is_platform_admin ? 'Zero-Access' : tenant?.name || user.organization}
                  </span>
                </div>
              </div>
            )}

            <div
              className={`flex items-center ${
                collapsed ? 'flex-col gap-1.5' : 'justify-between gap-2'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setAccountModalTab('profile');
                  setAccountModalOpen(true);
                  if (isMobile) setMobileNavOpen(false);
                }}
                title="Editar mi perfil, foto y contraseña"
                className={`group flex items-center gap-2 min-w-0 text-left rounded-lg transition-colors ${
                  collapsed ? 'p-0.5' : 'flex-1 p-1 -m-1 hover:bg-white/[0.05]'
                }`}
              >
                {user.avatar_data ? (
                  <img
                    src={user.avatar_data}
                    alt={user.full_name}
                    className="w-7 h-7 rounded-lg object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-lg bg-white/[0.06] flex items-center justify-center font-mono text-[11px] font-bold text-slate-200 shrink-0">
                    {userInitials || 'U'}
                  </div>
                )}
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-200 group-hover:text-white truncate transition-colors">
                      {user.full_name}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {user.is_platform_admin ? 'Operador' : CLIENT_ROLE_LABEL[user.role] || user.role}
                    </div>
                  </div>
                )}
              </button>

              <div className={`flex items-center ${collapsed ? 'flex-col gap-1' : 'gap-0.5'}`}>
                <button
                  type="button"
                  onClick={() => {
                    setAccountModalTab('profile');
                    setAccountModalOpen(true);
                  }}
                  title="Editar perfil y contraseña"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
                >
                  <UserCog className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountModalTab('support');
                    setAccountModalOpen(true);
                  }}
                  title="Centro de ayuda y soporte"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition-colors"
                >
                  <LifeBuoy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-300 hover:bg-red-500/10 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="relative min-h-screen text-slate-100 flex">
      <DynamicBackdrop variant="workspace" />

      {/* Desktop Sidebar */}
      <aside
        className={`relative z-20 hidden lg:block shrink-0 sticky top-0 h-screen transition-[width] duration-500 ease-spring ${
          sidebarCollapsed ? 'w-[70px]' : 'w-[258px]'
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-black/70 backdrop-blur-sm flex animate-reveal-fade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileNavOpen(false);
          }}
        >
          <div className="w-[272px] max-w-[85vw] h-full animate-drawer-in">{sidebarContent(true)}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Clean Contextual Topbar */}
        <header className="h-14 topbar-glass sticky top-0 z-30 px-4 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
              aria-label="Abrir navegación"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="hidden sm:inline text-slate-500">{TAB_META[activeTab].section}</span>
              <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-600 shrink-0" />
              <span className="font-semibold text-slate-100 truncate">{TAB_META[activeTab].title}</span>
              {selectedAudit && showAuditKPIs && (
                <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-md bg-white/[0.05] text-[11px] font-medium text-slate-200 truncate max-w-[220px]">
                  {selectedAudit.name}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Command palette trigger */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="btn-secondary hidden sm:inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-xs text-slate-400"
              title="Abrir paleta de comandos (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <span>Ir a...</span>
              <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-black/35 font-mono text-[10px] text-slate-400">
                <Command className="w-2.5 h-2.5" />K
              </kbd>
            </button>

            {/* Guided mode toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !beginnerMode;
                setBeginnerMode(next);
                localStorage.setItem('urraka_beginner_mode', String(next));
              }}
              className={`btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                beginnerMode
                  ? 'bg-accent/10 border-accent/25 text-accent'
                  : 'bg-white/[0.03] border-white/[0.06] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
              }`}
              title="Activar o desactivar la guía paso a paso"
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Guía</span>
              <span className="font-mono text-[10px]">{beginnerMode ? 'ON' : 'OFF'}</span>
            </button>

            {/* Storage sovereignty pill */}
            <button
              type="button"
              onClick={() => navigateToTab('saas')}
              className="btn-secondary hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs"
              title="Soberanía de archivos y almacenamiento"
            >
              <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
              <span>{storageShortLabel[storageConfig?.mode || 'saas_cloud'] || 'Nube SaaS'}</span>
            </button>

            {/* 2FA status */}
            <button
              type="button"
              onClick={() => {
                setAccountModalTab('security');
                setAccountModalOpen(true);
              }}
              className={`btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
                user.mfa_enabled
                  ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                  : 'bg-white/[0.03] border-white/[0.06] text-slate-300 hover:bg-white/[0.06]'
              }`}
              title="Verificación de correo y Doble Factor 2FA"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{user.mfa_enabled ? '2FA Activo' : 'Activar 2FA'}</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 lg:px-8 py-6 space-y-6">
          {/* Floating Notice Pills (instead of rigid full-bleed horizontal bars) */}
          {(!user.email_verified || aiConfig?.mode === 'local') && (
            <div className="space-y-2.5 animate-reveal-fade">
              {!user.email_verified && (
                <div className="panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300 border-l-2 border-l-accent">
                  <span className="flex items-center gap-2.5">
                    <MailCheck className="w-4 h-4 text-accent shrink-0" />
                    <span>
                      <strong className="text-white">Verifica tu correo ({user.email})</strong> con el código de 6 dígitos.
                      {demoVerifyCode && (
                        <span className="ml-2 font-mono px-1.5 py-0.5 rounded bg-black/40 text-amber-300">
                          Demo: {demoVerifyCode}
                        </span>
                      )}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountModalTab('security');
                      setAccountModalOpen(true);
                    }}
                    className="font-medium text-accent hover:text-cyan-200 underline underline-offset-2"
                  >
                    Verificar ahora
                  </button>
                </div>
              )}

              {aiConfig?.mode === 'local' && (
                <div className="panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200/90 border-l-2 border-l-amber-400">
                  <span className="flex items-center gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      <strong>IA Local ({aiConfig.endpoint_url || 'sin URL'}):</strong> asegúrate de tener tu servidor
                      encendido y actualiza la IP si cambió.
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAiLoginPrompt(false);
                      setAiModalOpen(true);
                    }}
                    className="font-medium text-amber-300 hover:text-white underline underline-offset-2"
                  >
                    Probar / cambiar IP
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Beginner Guide Banner (stays calmly anchored without re-animating per tab) */}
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
                navigateToTab('questionnaire');
                setOpenQuestionnaireModal(true);
              }}
              onGoTab={(t) => {
                if (!selectedAudit && (t === 'controls' || t === 'analyzer' || t === 'reports')) {
                  setNewAuditOpen(true);
                  return;
                }
                navigateToTab(t);
                // Scroll smoothly to the target section (essential on mobile & when already on that tab)
                window.setTimeout(() => {
                  stageAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 140);
              }}
            />
          )}

          {/* Spatial Two-Phase Stage (Page Header + KPIs + Active Module glide together) */}
          <div
            ref={stageAnchorRef}
            key={displayedTab}
            className="stage-view space-y-6 scroll-mt-20"
            data-phase={transitionPhase}
            data-dir={transitionDir}
          >
            {/* Seamless Page Header */}
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-[26px] font-bold text-white tracking-tight">
                  {TAB_META[displayedTab].title}
                </h1>
                <p className="text-xs sm:text-[13px] text-slate-400 mt-1">{TAB_META[displayedTab].subtitle}</p>
              </div>

              {selectedAudit && showAuditKPIs && (
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="px-3 py-1.5 rounded-xl bg-white/[0.035] font-medium text-slate-200">
                    {selectedAudit.name}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => setNewAuditOpen(true)}
                      className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      Nueva auditoría
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Empty state when no audits */}
            {!selectedAudit &&
            displayedTab !== 'saas' &&
            displayedTab !== 'shield' &&
            displayedTab !== 'osint' &&
            displayedTab !== 'vulns' &&
            displayedTab !== 'platform_admin' ? (
              <div className="panel rounded-2xl p-12 text-center space-y-5 max-w-2xl mx-auto my-8">
                <div className="w-14 h-14 rounded-2xl bg-surface-2 border border-line mx-auto flex items-center justify-center">
                  <ShieldCheck className="w-7 h-7 text-accent" />
                </div>
                <div className="space-y-2">
                  <h2 className="font-display text-xl font-bold text-white">Crea tu primera auditoría normativa</h2>
                  <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
                    Selecciona ENS (RD 311/2022), ISO/IEC 27001:2022, RGPD/LOPDGDD o Directiva NIS2 para generar la matriz
                    de controles, custodiar evidencias SHA-256 y emitir informes ejecutivos.
                  </p>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setNewAuditOpen(true)}
                    className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm"
                  >
                    <FolderPlus className="w-4 h-4" />
                    Crear primera auditoría
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Executive KPI Strip */}
                {showAuditKPIs && selectedAudit && (
                  <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3">
                    {/* Primary Compliance Card with animated SVG Ring */}
                    <div className="panel interactive-card rounded-2xl p-4 sm:col-span-2 xl:col-span-4 flex items-center gap-4">
                      <ComplianceRing value={selectedAudit.stats.compliance_rate} size={62} strokeWidth={5} />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div>
                          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                            Cumplimiento global
                          </div>
                          <div className="text-xs font-semibold text-slate-100 truncate mt-0.5">
                            {selectedAudit.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {selectedAudit.framework_code} · {selectedAudit.organization}
                          </div>
                        </div>
                        {/* Segmented mini distribution bar */}
                        <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden flex gap-px">
                          <div
                            className="bg-emerald-400 transition-all duration-700"
                            style={{ width: `${(selectedAudit.stats.compliant / totalControlsCount) * 100}%` }}
                            title={`Conformes: ${selectedAudit.stats.compliant}`}
                          />
                          <div
                            className="bg-amber-400 transition-all duration-700"
                            style={{ width: `${(selectedAudit.stats.partial / totalControlsCount) * 100}%` }}
                            title={`Parciales: ${selectedAudit.stats.partial}`}
                          />
                          <div
                            className="bg-red-400 transition-all duration-700"
                            style={{ width: `${(selectedAudit.stats.non_compliant / totalControlsCount) * 100}%` }}
                            title={`No conformes: ${selectedAudit.stats.non_compliant}`}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Secondary metric cards */}
                    <div className="panel interactive-card rounded-2xl p-4 xl:col-span-2 flex flex-col justify-between">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Madurez media</div>
                      <div className="mt-2 flex items-baseline gap-1">
                        <span className="font-display text-2xl font-bold text-white">
                          <AnimatedStat value={selectedAudit.stats.avg_maturity} decimals={1} />
                        </span>
                        <span className="text-xs font-mono text-slate-500">/ 5.0</span>
                      </div>
                    </div>

                    <div className="panel interactive-card rounded-2xl p-4 xl:col-span-2 flex flex-col justify-between">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                        Conformes / Parcial
                      </div>
                      <div className="mt-2 flex items-baseline gap-1.5">
                        <span className="font-display text-2xl font-bold text-emerald-400">
                          <AnimatedStat value={selectedAudit.stats.compliant} />
                        </span>
                        <span className="text-slate-600 font-mono">/</span>
                        <span className="font-display text-lg font-semibold text-amber-300">
                          <AnimatedStat value={selectedAudit.stats.partial} />
                        </span>
                      </div>
                    </div>

                    <div className="panel interactive-card rounded-2xl p-4 xl:col-span-2 flex flex-col justify-between">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Brechas abiertas</div>
                      <div className="mt-2 flex items-baseline justify-between">
                        <span
                          className={`font-display text-2xl font-bold ${
                            selectedAudit.stats.non_compliant > 0 ? 'text-red-400' : 'text-slate-200'
                          }`}
                        >
                          <AnimatedStat value={selectedAudit.stats.non_compliant} />
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">NO CONF.</span>
                      </div>
                    </div>

                    <div className="panel interactive-card rounded-2xl p-4 xl:col-span-2 flex flex-col justify-between">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Evidencias</div>
                      <div className="mt-2 flex items-baseline justify-between">
                        <span className="font-display text-2xl font-bold text-slate-100">
                          <AnimatedStat value={selectedAudit.stats.evidence_count} />
                        </span>
                        <span className="text-[10px] font-mono text-accent">SHA-256</span>
                      </div>
                    </div>
                  </section>
                )}

                {/* Active Module Content */}
                <div className="urraka-workspace-scope">
                  {/* TAB 0: QUESTIONNAIRE */}
                  {displayedTab === 'questionnaire' && selectedAudit && (
                    <QuestionnaireTab
                      audit={selectedAudit}
                      beginnerMode={beginnerMode}
                      readOnly={readOnly}
                      autoOpenModal={openQuestionnaireModal}
                      onModalHandled={() => setOpenQuestionnaireModal(false)}
                      onUpdated={refreshSelectedAudit}
                      onJumpToControl={(ctrlId) => {
                        setSelectedControlId(ctrlId);
                        navigateToTab('controls');
                      }}
                    />
                  )}

                  {/* TAB 1: CONTROLS & EVIDENCES */}
                  {displayedTab === 'controls' && selectedAudit && (
                  <div className="grid lg:grid-cols-12 gap-5 items-start">
                    <div className={`${selectedControl ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-4`}>
                      {/* Filter Toolbar */}
                      <div className="panel rounded-2xl p-3.5 space-y-3">
                        <div className="flex flex-wrap gap-2.5">
                          <div className="relative flex-1 min-w-[220px]">
                            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder="Filtrar por código, título, normativa o dominio..."
                              className="field-input w-full pl-9 pr-3 py-2 rounded-xl text-xs"
                            />
                          </div>
                          {selectedAudit.framework_codes && selectedAudit.framework_codes.length > 1 && (
                            <select
                              value={frameworkFilter}
                              onChange={(e) => setFrameworkFilter(e.target.value)}
                              className="field-input px-3 py-2 rounded-xl text-xs"
                            >
                              <option value="all">Todas las normativas</option>
                              {selectedAudit.framework_codes.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-1">
                            {[
                              { id: 'all', label: 'Todos' },
                              { id: 'non_compliant', label: 'No conformes' },
                              { id: 'partial', label: 'Parciales' },
                              { id: 'pending', label: 'Pendientes' },
                              { id: 'compliant', label: 'Conformes' },
                            ].map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => setStatusFilter(st.id)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                                  statusFilter === st.id
                                    ? 'bg-surface-3 text-white border border-line'
                                    : 'text-slate-400 hover:text-slate-200 hover:bg-surface-2/60 border border-transparent'
                                }`}
                              >
                                {st.label}
                              </button>
                            ))}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {filteredControls.length} / {selectedAudit.controls?.length || 0} controles
                          </span>
                        </div>
                      </div>

                      {/* Controls Matrix List */}
                      <div className="space-y-2">
                        {filteredControls.map((ctrl) => {
                          const isSelected = selectedControlId === ctrl.id;
                          return (
                            <button
                              key={ctrl.id}
                              type="button"
                              onClick={() => setSelectedControlId(ctrl.id)}
                              className={`interactive-row relative w-full text-left p-4 pl-5 rounded-xl border overflow-hidden ${
                                isSelected
                                  ? 'bg-surface-2 border-accent/50 shadow-accent-ring'
                                  : 'bg-surface-1/90 border-line-subtle'
                              }`}
                            >
                              <span
                                className={`absolute left-0 top-0 bottom-0 w-1 ${STATUS_BAR[ctrl.status] || 'bg-slate-600'}`}
                              />
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 min-w-0">
                                  {ctrl.framework_code && (
                                    <span className="px-1.5 py-0.5 rounded bg-surface-2 border border-line-subtle font-mono text-[10px] font-semibold text-slate-300">
                                      {ctrl.framework_code}
                                    </span>
                                  )}
                                  <span className="font-mono text-xs font-semibold text-accent">{ctrl.code}</span>
                                  <span className="text-sm font-semibold text-slate-100">{ctrl.title}</span>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[11px] font-medium shrink-0 ${
                                    STATUS_BADGE[ctrl.status]
                                  }`}
                                >
                                  {STATUS_TEXT[ctrl.status]}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-3 mt-2.5 text-[11px] text-slate-400">
                                <span className="truncate">{ctrl.domain}</span>
                                <div className="flex items-center gap-3 shrink-0 font-mono">
                                  <span className="inline-flex items-center gap-1" title="Nivel de madurez">
                                    {[1, 2, 3, 4, 5].map((dot) => (
                                      <span
                                        key={dot}
                                        className={`w-1.5 h-1.5 rounded-full ${
                                          dot <= ctrl.maturity_level ? 'bg-accent' : 'bg-surface-3'
                                        }`}
                                      />
                                    ))}
                                    <span className="ml-1 text-[10px] text-slate-400 tabular-nums">
                                      {ctrl.maturity_level}/5
                                    </span>
                                  </span>
                                  <span className="text-slate-500">·</span>
                                  <span className="tabular-nums">{ctrl.evidences.length} ev.</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded border text-[10px] uppercase ${
                                      CRITICALITY_BADGE[ctrl.criticality] || CRITICALITY_BADGE.low
                                    }`}
                                  >
                                    {ctrl.criticality}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}

                        {filteredControls.length === 0 && (
                          <div className="panel rounded-2xl p-10 text-center text-xs text-slate-500">
                            No hay controles que coincidan con el filtro actual.
                          </div>
                        )}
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
                {displayedTab === 'analyzer' && selectedAudit && (
                  <MassiveAnalyzerTab
                    auditId={selectedAudit.id}
                    storageConfig={storageConfig}
                    readOnly={readOnly}
                    onApplied={refreshSelectedAudit}
                    onAnalysisCountChange={setAnalysesCount}
                  />
                )}

                {/* TAB 2B: DEFENSIVE TECH AUDIT & EMAIL SHIELD */}
                {displayedTab === 'shield' && (
                  <SecurityShieldTab
                    auditId={selectedAudit?.id || null}
                    storageConfig={storageConfig}
                    readOnly={readOnly}
                  />
                )}

                {/* TAB 2C: OSINT */}
                {displayedTab === 'osint' && (
                  <OsintDomainTab auditId={selectedAudit?.id || null} readOnly={readOnly} />
                )}

                {/* TAB 2D: VULNERABILITY MANAGER */}
                {displayedTab === 'vulns' && (
                  <VulnerabilityManagerTab auditId={selectedAudit?.id || null} readOnly={readOnly} />
                )}

                {/* TAB 3: REPORTS & CUSTOM BRANDING */}
                {displayedTab === 'reports' && selectedAudit && (
                  <ReportsTab
                    audit={selectedAudit}
                    readOnly={readOnly}
                    execSummary={execSummary}
                    summaryLoading={summaryLoading}
                    onExecSummaryChange={setExecSummary}
                    onGenerateSummary={handleGenerateSummary}
                    onSaveSummary={handleSaveSummary}
                    onExported={(fmt) => {
                      localStorage.setItem(`urraka_exported_${selectedAudit.id}`, 'true');
                      setHasExportedReport(true);
                      setToast(`Informe ${fmt.toUpperCase()} personalizado descargado correctamente.`);
                    }}
                    onNotify={setToast}
                  />
                )}

                {/* TAB 4: SAAS WORKSPACE */}
                {displayedTab === 'saas' && (
                  <SaaSWorkspaceTab
                    user={user}
                    tenant={tenant}
                    storageConfig={storageConfig}
                    onTenantUpdated={setTenant}
                    onStorageUpdated={setStorageConfig}
                    onAccountErased={handleLogout}
                  />
                )}

                {/* TAB 5: PLATFORM ADMIN */}
                {displayedTab === 'platform_admin' && user.is_platform_admin && (
                  <PlatformAdminTab currentTenantId={user.tenant_id} />
                )}
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {/* Floating Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md animate-toast-slide">
          <div className="panel-elevated rounded-xl px-4 py-3 border-l-2 border-l-accent flex items-center gap-3 text-xs text-slate-100">
            <Check className="w-4 h-4 text-accent shrink-0" />
            <span className="leading-snug">{toast}</span>
            <button
              type="button"
              onClick={() => setToast('')}
              className="p-1 rounded text-slate-500 hover:text-white transition-colors ml-1"
              aria-label="Cerrar notificación"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Command Palette (Ctrl+K) */}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commandItems} />

      {/* New Audit Modal */}
      {newAuditOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setNewAuditOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateAudit}
            className="panel-elevated rounded-2xl max-w-lg w-full overflow-hidden animate-modal-in"
          >
            <div className="px-6 py-4 border-b border-line-subtle flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-white">Nueva Auditoría Normativa</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Combina una o varias normativas en un único proyecto unificado.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewAuditOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-2">
                  Normativas a incluir
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {frameworks.map((fw) => {
                    const checked = newFrameworks.includes(fw.code);
                    return (
                      <button
                        key={fw.code}
                        type="button"
                        onClick={() => toggleNewFramework(fw.code)}
                        className={`btn-tactile p-3 rounded-xl border text-left ${
                          checked
                            ? 'bg-accent/10 border-accent/50 text-white'
                            : 'bg-canvas border-line-subtle text-slate-400 hover:border-line'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-accent">{fw.code}</span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {fw.control_count} ctrl.
                          </span>
                        </div>
                        <div className="text-xs font-medium mt-1 truncate">{fw.name}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-400 mt-2 font-mono">
                  Selección: <span className="text-slate-200">{newFrameworks.join(' + ')}</span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Nombre del proyecto</label>
                <input
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Ej. Auditoría ENS 2026 - Sede Central"
                  className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Organización auditada</label>
                <input
                  required
                  value={newOrg}
                  onChange={(e) => setNewOrg(e.target.value)}
                  placeholder="Ej. Acme España SA"
                  className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">Alcance</label>
                <textarea
                  rows={2}
                  value={newScope}
                  onChange={(e) => setNewScope(e.target.value)}
                  placeholder="Sistemas críticos, CPD, red corporativa y dispositivos móviles..."
                  className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-line-subtle bg-canvas/50 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewAuditOpen(false)}
                className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
              >
                Cancelar
              </button>
              <button type="submit" className="btn-primary px-5 py-2 rounded-xl text-xs font-semibold">
                Crear auditoría
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BYOAI Modal */}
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

      {/* Account Profile, Security & Help/Support Modal */}
      <AccountSecurityAndSupportModal
        open={accountModalOpen}
        initialTab={accountModalTab}
        user={user}
        tenant={tenant}
        demoVerifyCode={demoVerifyCode}
        onClose={() => setAccountModalOpen(false)}
        onUserUpdated={setUser}
        onTenantUpdated={setTenant}
        onAccountErased={handleLogout}
        onDemoCodeReceived={setDemoVerifyCode}
      />
    </div>
  );
}

export default App;
