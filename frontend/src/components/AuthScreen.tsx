import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FileSearch,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { api } from '../api';
import { DynamicBackdrop } from './ui/DynamicBackdrop';
import type { User } from '../types';

interface Props {
  onAuthenticated: (user: User, demoVerifyCode?: string) => void;
}

type AuthView = 'login' | 'register' | 'forgot' | 'reset';

const CAPABILITIES = [
  {
    icon: Lock,
    tag: 'ZERO-TRUST',
    title: 'Custodia criptográfica',
    desc: 'Argon2id, aislamiento multi-tenant, verificación 2FA TOTP y firma SHA-256 por evidencia.',
  },
  {
    icon: Cpu,
    tag: 'NERDIX BYOAI',
    title: 'IA local o en la nube',
    desc: 'Conecta Ollama o LM Studio en tu propia red (con chequeo de IP dinámica) o Gemini / OpenAI.',
  },
  {
    icon: FileSearch,
    tag: 'STREAMING O(1)',
    title: 'Volcados +55.000 págs.',
    desc: 'Escaneo masivo de PDF y logs con redacción automática de PII antes de salir del entorno.',
  },
  {
    icon: Building2,
    tag: 'ENS · ISO · NIS2',
    title: 'Auditoría multi-norma',
    desc: 'Evalúa ENS, ISO 27001:2022, RGPD/LOPDGDD y NIS2 en un único proyecto con informes PDF/DOCX.',
  },
];

const JWT_SHAPE_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function readResetTokenFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('reset_token') || '').trim();
  } catch {
    return '';
  }
}

function clearResetTokenFromUrl() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('reset_token')) {
      url.searchParams.delete('reset_token');
      window.history.replaceState({}, '', url.pathname + (url.search || '') + (url.hash || ''));
    }
  } catch {
    // ignore
  }
}

export const AuthScreen: React.FC<Props> = ({ onAuthenticated }) => {
  const initialToken = readResetTokenFromUrl();
  const [mode, setMode] = useState<AuthView>(initialToken ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  // Forgot & Reset password flow state
  const [forgotInfo, setForgotInfo] = useState<{
    message: string;
    expires_minutes: number;
    cooldown_hours: number;
    cooldown_active?: boolean;
    demo_reset_url?: string;
  } | null>(null);
  const [resetToken, setResetToken] = useState(initialToken);
  const [resetInspecting, setResetInspecting] = useState(Boolean(initialToken));
  const [resetMeta, setResetMeta] = useState<{
    valid: boolean;
    mfa_required: boolean;
    email_masked: string;
    expires_in_minutes: number;
    message: string;
  } | null>(null);
  const [resetMfaCode, setResetMfaCode] = useState('');

  // Inspect reset token whenever we enter reset mode with a token
  useEffect(() => {
    if (mode !== 'reset' || !resetToken) return;
    let active = true;
    setResetInspecting(true);
    setError('');
    api
      .inspectResetToken(resetToken)
      .then((res) => {
        if (active) setResetMeta(res);
      })
      .catch(() => {
        if (active) {
          setResetMeta({
            valid: false,
            mfa_required: false,
            email_masked: '',
            expires_in_minutes: 0,
            message: 'No se pudo verificar el enlace de recuperación.',
          });
        }
      })
      .finally(() => {
        if (active) setResetInspecting(false);
      });
    return () => {
      active = false;
    };
  }, [mode, resetToken]);

  const passwordChecks = useMemo(() => {
    return {
      length: password.length >= 12,
      upper: /[A-Z]/.test(password),
      lower: /[a-z]/.test(password),
      digit: /\d/.test(password),
      symbol: /[^A-Za-z0-9]/.test(password),
    };
  }, [password]);

  const strengthScore = Object.values(passwordChecks).filter(Boolean).length;

  const goBackToLogin = (successNotice = '') => {
    clearResetTokenFromUrl();
    setResetToken('');
    setResetMeta(null);
    setResetMfaCode('');
    setForgotInfo(null);
    setPassword('');
    setConfirmPassword('');
    setMfaChallenge('');
    setMfaCode('');
    setError('');
    setNotice(successNotice);
    setMode('login');
  };

  const openDemoResetUrl = (urlStr: string) => {
    try {
      const parsed = new URL(urlStr, window.location.origin);
      const tok = parsed.searchParams.get('reset_token') || '';
      if (tok) {
        setResetToken(tok);
        setPassword('');
        setConfirmPassword('');
        setResetMfaCode('');
        setError('');
        setNotice('');
        setMode('reset');
        return;
      }
    } catch {
      // fallback
    }
    window.location.href = urlStr;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (mode === 'forgot') {
      setLoading(true);
      try {
        const res = await api.forgotPassword(email);
        setForgotInfo(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo procesar la recuperación');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password !== confirmPassword) {
        setError('La nueva contraseña y su confirmación no coinciden.');
        return;
      }
      if (resetMeta?.mfa_required && !resetMfaCode.trim()) {
        setError('Introduce tu código 2FA (o un código de recuperación) para confirmar el cambio.');
        return;
      }
      setLoading(true);
      try {
        const res = await api.confirmPasswordReset({
          token: resetToken,
          new_password: password,
          mfa_code: resetMeta?.mfa_required ? resetMfaCode.trim() : '',
        });
        goBackToLogin(res.message);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo restablecer la contraseña');
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      if (mfaChallenge) {
        if (!JWT_SHAPE_RE.test(mfaChallenge)) {
          setMfaChallenge('');
          setError('Reto 2FA no válido. Inicia sesión de nuevo.');
          return;
        }
        const pair = await api.verifyLoginMfa(mfaChallenge, mfaCode);
        if (pair.user) onAuthenticated(pair.user);
        return;
      }
      const pair =
        mode === 'register'
          ? await api.register({ email, full_name: fullName, organization, password })
          : await api.login({ email, password });

      if (pair.mfa_required && pair.mfa_challenge_token) {
        if (!JWT_SHAPE_RE.test(pair.mfa_challenge_token)) {
          setError('Respuesta 2FA inválida del servidor.');
          return;
        }
        setMfaChallenge(pair.mfa_challenge_token);
        setMfaCode('');
        return;
      }
      if (pair.user) {
        onAuthenticated(pair.user, pair.demo_verification_code || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error de autenticación');
    } finally {
      setLoading(false);
    }
  };

  const renderStrengthMeter = () => (
    <div className="mt-2.5 space-y-2">
      <div className="grid grid-cols-5 gap-1">
        {[1, 2, 3, 4, 5].map((lvl) => (
          <div
            key={lvl}
            className={`h-1 rounded-full transition-colors duration-200 ${
              strengthScore >= lvl
                ? strengthScore >= 5
                  ? 'bg-emerald-400'
                  : strengthScore >= 3
                    ? 'bg-accent'
                    : 'bg-amber-400'
                : 'bg-surface-3'
            }`}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400">
        {[
          { ok: passwordChecks.length, label: '12+ caracteres' },
          { ok: passwordChecks.upper, label: 'Mayúscula' },
          { ok: passwordChecks.lower, label: 'Minúscula' },
          { ok: passwordChecks.digit, label: 'Número' },
          { ok: passwordChecks.symbol, label: 'Símbolo' },
        ].map((r) => (
          <span
            key={r.label}
            className={`inline-flex items-center gap-1 transition-colors ${
              r.ok ? 'text-emerald-400' : 'text-slate-500'
            }`}
          >
            <Check className="w-2.5 h-2.5" />
            {r.label}
          </span>
        ))}
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen text-slate-100 flex flex-col justify-between">
      <DynamicBackdrop variant="auth" />

      {/* Minimal top strip */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-6 pt-6 flex items-center justify-between animate-reveal-fade">
        <div className="flex items-center gap-3.5">
          <img
            src="/brand/urraka-shield.svg"
            alt="Urraka"
            className="w-[62px] h-[74px] object-contain drop-shadow-[0_6px_18px_rgba(34,211,238,0.18)]"
          />
          <div className="flex items-center gap-2.5">
            <span className="font-display font-extrabold text-xl tracking-tight text-white">Urraka</span>
            <span className="px-2 py-0.5 rounded-md bg-white/[0.06] font-mono text-[10px] text-slate-300">
              GRC · FORENSE
            </span>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-slate-400">
          <span className="relative flex h-2 w-2 text-emerald-400">
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400 status-dot-pulse" />
          </span>
          ENTORNO CIFRADO · TLS / SHA-256
        </div>
      </header>

      {/* Main split */}
      <main className="relative z-10 w-full max-w-6xl mx-auto px-6 py-10 lg:py-12 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left editorial column */}
        <div className="lg:col-span-7 space-y-8 stagger-list">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-surface-1 border border-line-subtle text-[11px] font-mono text-slate-300">
              <ShieldCheck className="w-3.5 h-3.5 text-accent" />
              <span>PLATAFORMA DE CUMPLIMIENTO Y AUDITORÍA TÉCNICA</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-white leading-[1.12] tracking-tight">
              Auditoría normativa rigurosa, sin el ruido documental.
            </h1>

            <p className="text-slate-400 text-sm sm:text-[15px] leading-relaxed max-w-xl">
              Centraliza evaluaciones de <strong className="text-slate-200 font-semibold">ENS, ISO 27001:2022, RGPD y NIS2</strong>,
              verifica evidencias con huella SHA-256 y acelera los informes ejecutivos junto a{' '}
              <span className="inline-flex items-center gap-1.5 align-middle px-2 py-0.5 rounded-md bg-surface-2 border border-line-subtle text-slate-200 text-xs font-medium">
                <img src="/brand/nerdix-avatar.svg" alt="Nerdix" className="w-3.5 h-3.5 rounded-sm" />
                Nerdix IA
              </span>
              .
            </p>
          </div>

          {/* Architectural capability matrix */}
          <div className="grid sm:grid-cols-2 gap-3">
            {CAPABILITIES.map((item) => (
              <div
                key={item.title}
                className="panel interactive-card rounded-2xl p-4 sm:p-5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <item.icon className="w-4 h-4 text-accent" />
                  <span className="font-mono text-[10px] tracking-wider text-slate-500">{item.tag}</span>
                </div>
                <h2 className="text-sm font-semibold text-slate-100">{item.title}</h2>
                <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right authentication console */}
        <div className="lg:col-span-5 animate-reveal-up">
          <div className="panel-elevated rounded-2xl p-6 sm:p-7 space-y-6">
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                {mfaChallenge
                  ? 'Verificación en dos pasos'
                  : mode === 'forgot'
                    ? 'Recuperar contraseña'
                    : mode === 'reset'
                      ? 'Crear nueva contraseña'
                      : mode === 'login'
                        ? 'Accede a tu workspace'
                        : 'Crea un nuevo workspace'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {mfaChallenge
                  ? 'Introduce el código temporal de tu autenticador o un código de recuperación.'
                  : mode === 'forgot'
                    ? 'Te enviaremos un enlace temporal seguro a tu correo para cambiar la contraseña sin necesidad de la anterior.'
                    : mode === 'reset'
                      ? 'Establece una contraseña segura nueva para recuperar el acceso a tu cuenta.'
                      : mode === 'login'
                        ? 'Introduce tus credenciales corporativas para continuar.'
                        : 'Provisiona un entorno aislado multi-tenant para tu equipo en segundos.'}
              </p>
            </div>

            {/* Animated segmented switcher (only in login/register) */}
            {!mfaChallenge && (mode === 'login' || mode === 'register') && (
              <div className="relative grid grid-cols-2 p-1 rounded-xl bg-canvas border border-line-subtle">
                <div
                  className={`absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-lg bg-surface-3 border border-line transition-transform duration-300 ease-spring ${
                    mode === 'register' ? 'translate-x-[calc(100%+0px)]' : 'translate-x-0'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setNotice('');
                  }}
                  className={`relative z-10 py-2 text-xs font-semibold transition-colors ${
                    mode === 'login' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Iniciar sesión
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setNotice('');
                  }}
                  className={`relative z-10 py-2 text-xs font-semibold transition-colors ${
                    mode === 'register' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Crear Workspace
                </button>
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs animate-reveal-fade">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                <span>{notice}</span>
              </div>
            )}

            {/* === MODE: FORGOT PASSWORD === */}
            {mode === 'forgot' && (
              <div className="space-y-4 view-enter">
                {!forgotInfo ? (
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Correo corporativo de tu cuenta
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="email"
                          required
                          autoFocus
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="auditor@empresa.es"
                          className="field-input w-full pl-10 pr-3.5 py-2.5 rounded-xl text-sm"
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-canvas border border-line-subtle text-[11px] text-slate-400 space-y-1">
                      <div className="flex items-center gap-1.5 font-medium text-slate-300">
                        <Clock className="w-3.5 h-3.5 text-accent" />
                        Medidas de seguridad de recuperación
                      </div>
                      <p className="leading-relaxed">
                        El enlace es de un solo uso, caduca automáticamente y solo se permite una recuperación por periodo (24 h por defecto). Si tienes 2FA activo, también te pediremos tu código autenticador.
                      </p>
                    </div>

                    {error && (
                      <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="group btn-primary w-full py-2.5 px-4 rounded-xl disabled:opacity-50 font-semibold text-sm inline-flex items-center justify-center gap-2"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                      <span>{loading ? 'Enviando enlace...' : 'Enviar enlace de recuperación'}</span>
                    </button>
                  </form>
                ) : (
                  <div className="space-y-4 animate-reveal-fade">
                    <div
                      className={`p-4 rounded-xl border text-xs space-y-2 ${
                        forgotInfo.cooldown_active
                          ? 'bg-amber-950/25 border-amber-500/30 text-amber-200'
                          : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-2">
                        {forgotInfo.cooldown_active ? (
                          <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        )}
                        {forgotInfo.cooldown_active ? 'Límite de recuperación activo' : 'Solicitud procesada'}
                      </div>
                      <p className="leading-relaxed">{forgotInfo.message}</p>
                      <div className="text-[11px] font-mono opacity-80">
                        Validez del enlace: {forgotInfo.expires_minutes} min · Límite: 1 cada {forgotInfo.cooldown_hours} h
                      </div>
                    </div>

                    {forgotInfo.demo_reset_url && (
                      <div className="p-3.5 rounded-xl bg-canvas border border-accent/30 space-y-2.5 text-xs">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-accent font-semibold">
                          Modo local sin SMTP configurado · Enlace de prueba
                        </div>
                        <p className="text-slate-400 text-[11px] leading-relaxed">
                          En producción este botón llega en el correo HTML corporativo de Urraka. Puedes probarlo directamente ahora:
                        </p>
                        <button
                          type="button"
                          onClick={() => openDemoResetUrl(forgotInfo.demo_reset_url!)}
                          className="btn-accent w-full py-2 px-3 rounded-xl font-bold text-xs inline-flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Abrir enlace de recuperación ahora
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => goBackToLogin()}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Volver al inicio de sesión
                </button>
              </div>
            )}

            {/* === MODE: RESET PASSWORD VIA TOKEN === */}
            {mode === 'reset' && (
              <div className="space-y-4 view-enter">
                {resetInspecting ? (
                  <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-400 font-mono">
                    <Loader2 className="w-5 h-5 animate-spin text-accent" />
                    <span>Verificando enlace criptográfico...</span>
                  </div>
                ) : !resetMeta?.valid ? (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-semibold text-white">Enlace no válido o caducado</div>
                        <p>{resetMeta?.message || 'El enlace de recuperación ya fue usado o expiró.'}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          clearResetTokenFromUrl();
                          setResetToken('');
                          setForgotInfo(null);
                          setMode('forgot');
                        }}
                        className="btn-primary flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold"
                      >
                        Solicitar nuevo enlace
                      </button>
                      <button
                        type="button"
                        onClick={() => goBackToLogin()}
                        className="btn-secondary py-2.5 px-4 rounded-xl text-xs font-medium"
                      >
                        Ir al login
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-4">
                    <div className="p-3 rounded-xl bg-canvas border border-line-subtle flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400 truncate">
                        Cuenta: <strong className="font-mono text-white">{resetMeta.email_masked}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-accent/10 text-accent font-mono text-[10px] shrink-0 tabular-nums">
                        Caduca en ~{resetMeta.expires_in_minutes} min
                      </span>
                    </div>

                    {resetMeta.mfa_required && (
                      <div className="p-3.5 rounded-xl bg-surface-2/80 border border-accent/35 space-y-2.5">
                        <div className="flex items-center gap-2 text-xs font-semibold text-accent">
                          <Smartphone className="w-4 h-4 shrink-0" />
                          Verificación en 2 pasos (2FA) requerida
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          Esta cuenta tiene doble factor activo. Introduce el código de 6 dígitos de tu app autenticadora o un código de recuperación.
                        </p>
                        <input
                          required
                          autoFocus
                          value={resetMfaCode}
                          onChange={(e) => setResetMfaCode(e.target.value)}
                          placeholder="123456 o XXXX-XXXX"
                          className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm text-center font-mono tracking-[0.22em]"
                        />
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-medium text-slate-300">Nueva contraseña</label>
                        {password.length > 0 && (
                          <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                            {strengthScore}/5 requisitos
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          className="field-input w-full pl-3.5 pr-10 py-2.5 rounded-xl text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-200 transition-colors"
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {renderStrengthMeter()}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Confirmar nueva contraseña
                      </label>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repite la nueva contraseña"
                        className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                      />
                    </div>

                    {error && (
                      <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                        <span>{error}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="btn-primary w-full py-2.5 px-4 rounded-xl disabled:opacity-50 font-semibold text-sm inline-flex items-center justify-center gap-2"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                      <span>{loading ? 'Guardando nueva contraseña...' : 'Guardar nueva contraseña'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => goBackToLogin()}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Cancelar y volver al login
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* === MODE: LOGIN / REGISTER / 2FA CHALLENGE === */}
            {(mode === 'login' || mode === 'register') && (
              <form onSubmit={handleSubmit} className="space-y-4">
                {mfaChallenge ? (
                  <div className="space-y-4 animate-reveal-fade">
                    <div className="p-3.5 rounded-xl bg-surface-2 border border-accent/30 text-xs text-slate-300 space-y-1">
                      <div className="font-semibold text-accent font-mono text-[11px] uppercase tracking-wider">
                        2FA TOTP requerido
                      </div>
                      <p>Abre Google Authenticator, Authy o introduce un código de recuperación de un solo uso.</p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        Código de verificación
                      </label>
                      <input
                        required
                        autoFocus
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        placeholder="123456 o XXXX-XXXX"
                        className="field-input w-full px-3.5 py-3 rounded-xl text-base text-center font-mono tracking-[0.25em]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaChallenge('');
                        setMfaCode('');
                        setError('');
                      }}
                      className="text-xs text-slate-400 hover:text-white transition-colors"
                    >
                      ← Volver a credenciales
                    </button>
                  </div>
                ) : (
                  <>
                    {mode === 'register' && (
                      <div className="grid sm:grid-cols-2 gap-3 animate-reveal-fade">
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1.5">Nombre completo</label>
                          <input
                            required
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Ana García"
                            className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1.5">Organización</label>
                          <input
                            required
                            value={organization}
                            onChange={(e) => setOrganization(e.target.value)}
                            placeholder="CyberAudit SL"
                            className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">Correo corporativo</label>
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="auditor@empresa.es"
                        className="field-input w-full px-3.5 py-2.5 rounded-xl text-sm"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-medium text-slate-300">Contraseña</label>
                        {mode === 'login' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setForgotInfo(null);
                              setError('');
                              setNotice('');
                              setMode('forgot');
                            }}
                            className="text-[11px] font-medium text-accent hover:text-cyan-200 transition-colors"
                          >
                            ¿Olvidaste tu contraseña?
                          </button>
                        ) : (
                          password.length > 0 && (
                            <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                              {strengthScore}/5 requisitos
                            </span>
                          )
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          className="field-input w-full pl-3.5 pr-10 py-2.5 rounded-xl text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-200 transition-colors"
                          aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>

                      {mode === 'register' && renderStrengthMeter()}
                    </div>
                  </>
                )}

                {error && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="group btn-primary w-full py-2.5 px-4 rounded-xl disabled:opacity-50 font-semibold text-sm inline-flex items-center justify-center gap-2"
                >
                  <span>
                    {loading
                      ? 'Verificando...'
                      : mfaChallenge
                        ? 'Confirmar acceso 2FA'
                        : mode === 'login'
                          ? 'Acceder al workspace'
                          : 'Provisionar workspace'}
                  </span>
                  {!loading && (
                    <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      {/* Subtle footer */}
      <footer className="relative z-10 w-full max-w-6xl mx-auto px-6 pb-6 pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>Urraka · Plataforma SaaS de Cumplimiento ENS · ISO 27001 · RGPD · NIS2</span>
        <span className="font-mono">Zero-Access Architecture · Argon2id</span>
      </footer>
    </div>
  );
};
