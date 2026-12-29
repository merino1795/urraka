import React, { useState } from 'react';
import { ShieldCheck, Lock, Building2, Cpu, FileSearch, AlertCircle } from 'lucide-react';
import { api } from '../api';
import type { User } from '../types';

interface Props {
  onAuthenticated: (user: User, demoVerifyCode?: string) => void;
}

export const AuthScreen: React.FC<Props> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [organization, setOrganization] = useState('');
  const [mfaChallenge, setMfaChallenge] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mfaChallenge) {
        const pair = await api.verifyLoginMfa(mfaChallenge, mfaCode);
        if (pair.user) onAuthenticated(pair.user);
        return;
      }
      const pair =
        mode === 'register'
          ? await api.register({ email, full_name: fullName, organization, password })
          : await api.login({ email, password });

      if (pair.mfa_required && pair.mfa_challenge_token) {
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950/30 flex items-center justify-center p-4">
      <div className="max-w-5xl w-full grid md:grid-cols-2 gap-8 items-center">
        {/* Left value proposition */}
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs font-semibold tracking-wide">
            <ShieldCheck className="w-4 h-4" />
            PLATAFORMA SAAS MULTI-TENANT DE CIBERSEGURIDAD
          </div>
          <div className="flex items-center gap-4">
            <img
              src="/brand/urraka-logo.svg"
              alt="Logo Urraka"
              className="w-16 h-16 rounded-2xl shadow-lg shadow-cyan-500/20 border border-slate-800"
            />
            <div>
              <h1 className="text-4xl font-extrabold tracking-tight text-white">
                Urra<span className="text-cyan-400">ka</span>
              </h1>
              <div className="flex items-center gap-2 mt-1">
                <img src="/brand/nerdix-avatar.svg" alt="Nerdix IA" className="w-5 h-5 rounded-md" />
                <span className="text-xs font-semibold text-violet-300">Con asistente IA Nerdix integrado</span>
              </div>
            </div>
          </div>
          <p className="text-slate-300 text-base leading-relaxed">
            Automatiza la parte más pesada de la ciberseguridad: documentación normativa
            (<strong className="text-white">ENS, ISO 27001:2022, RGPD/LOPDGDD y NIS2</strong>), cadena de custodia
            SHA-256 de evidencias, análisis en streaming de volcados masivos (+55.000 páginas) e informes PDF/DOCX con tu propia IA local u online.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            {[
              { icon: Lock, title: 'Seguridad Zero-Trust', desc: 'Argon2id, RBAC, aislamiento multi-tenant y magic bytes.' },
              { icon: Cpu, title: 'Nerdix: Tu IA Local u Online', desc: 'Conecta Ollama/LM Studio (check IP dinámica) o Gemini/OpenAI.' },
              { icon: FileSearch, title: 'Volcados +55.000 págs.', desc: 'Escaneo streaming O(1) RAM con redacción automática de PII.' },
              { icon: Building2, title: 'SaaS + App Android', desc: 'Trabajo en equipo por roles y captura de campo con Flutter.' },
            ].map((item) => (
              <div key={item.title} className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-800">
                <item.icon className="w-5 h-5 text-cyan-400 mb-2" />
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Right auth card */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-7 shadow-2xl">
          <div className="flex rounded-xl bg-slate-950 p-1 mb-6 border border-slate-800">
            <button
              type="button"
              onClick={() => { setMode('login'); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === 'login' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => { setMode('register'); setError(''); }}
              className={`flex-1 py-2 text-sm font-semibold rounded-lg transition ${
                mode === 'register' ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Crear Workspace SaaS
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mfaChallenge ? (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/40 text-cyan-200 text-xs space-y-1">
                  <div className="font-bold text-cyan-300">Verificación en 2 pasos (2FA) requerida</div>
                  <p>Introduce el código de 6 dígitos de tu app autenticadora (Google Authenticator / Authy) o un código de recuperación.</p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Código 2FA / Recuperación</label>
                  <input
                    required
                    autoFocus
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="123456 o XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-base text-center font-mono tracking-widest text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMfaChallenge('');
                    setMfaCode('');
                    setError('');
                  }}
                  className="text-xs text-slate-400 hover:text-white underline"
                >
                  ← Volver al inicio de sesión
                </button>
              </div>
            ) : (
              <>
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Nombre completo</label>
                      <input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ej. Ana García"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">Organización / Workspace SaaS</label>
                      <input
                        required
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        placeholder="Ej. CyberAudit Consultores SL"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Correo corporativo</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="auditor@empresa.es"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Contraseña</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-cyan-400"
                  />
                  {mode === 'register' && (
                    <p className="text-[11px] text-slate-400 mt-1">
                      Mínimo 10 caracteres con mayúsculas, minúsculas, números y símbolo (hash Argon2id).
                    </p>
                  )}
                </div>
              </>
            )}

            {error && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-bold text-sm transition"
            >
              {loading
                ? 'Verificando...'
                : mfaChallenge
                  ? 'Confirmar código 2FA'
                  : mode === 'login'
                    ? 'Acceder a Urraka'
                    : 'Provisionar Workspace SaaS'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
