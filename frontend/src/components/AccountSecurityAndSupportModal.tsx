import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  LifeBuoy,
  Loader2,
  MailCheck,
  Send,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { MFASetup, SupportTicket, User } from '../types';

interface Props {
  open: boolean;
  initialTab: 'security' | 'support';
  user: User;
  demoVerifyCode: string;
  onClose: () => void;
  onUserUpdated: (u: User) => void;
  onDemoCodeReceived: (code: string) => void;
}

export const AccountSecurityAndSupportModal: React.FC<Props> = ({
  open,
  initialTab,
  user,
  demoVerifyCode,
  onClose,
  onUserUpdated,
  onDemoCodeReceived,
}) => {
  const [tab, setTab] = useState<'security' | 'support'>(initialTab);

  // Email verification
  const [verifyCode, setVerifyCode] = useState('');
  const [busy, setBusy] = useState(false);

  // MFA / 2FA TOTP
  const [mfaSetup, setMfaSetup] = useState<MFASetup | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [disablePass, setDisablePass] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Help & Support
  const [supportInfo, setSupportInfo] = useState<{ support_email: string; smtp_configured: boolean; sla_notice: string } | null>(null);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [category, setCategory] = useState('soporte_tecnico');
  const [priority, setPriority] = useState('medium');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const [notice, setNotice] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setNotice('');
      setErr('');
      api.getSupportInfo().then(setSupportInfo).catch(() => {});
      api.listSupportTickets().then(setTickets).catch(() => {});
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const updated = await api.verifyEmail(verifyCode);
      onUserUpdated(updated);
      setVerifyCode('');
      setNotice('¡Correo electrónico verificado correctamente!');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Código incorrecto');
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const res = await api.resendVerification();
      if (res.demo_verification_code) onDemoCodeReceived(res.demo_verification_code);
      setNotice(res.message);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error reenviando código');
    } finally {
      setBusy(false);
    }
  };

  const handleStartMfa = async () => {
    setBusy(true);
    setErr('');
    setRecoveryCodes([]);
    try {
      const setup = await api.setupMfa();
      setMfaSetup(setup);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error iniciando 2FA');
    } finally {
      setBusy(false);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const res = await api.enableMfa(totpCode);
      setRecoveryCodes(res.recovery_codes);
      setMfaSetup(null);
      setTotpCode('');
      onUserUpdated({ ...user, mfa_enabled: true });
      setNotice('¡Doble factor 2FA activado! Guarda tus códigos de recuperación en un lugar seguro.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Código 2FA inválido');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api.disableMfa(disablePass, disableCode);
      setDisablePass('');
      setDisableCode('');
      onUserUpdated({ ...user, mfa_enabled: false });
      setNotice('Doble factor 2FA desactivado.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'No se pudo desactivar 2FA');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      const t = await api.createSupportTicket({ category, priority, subject, message });
      setTickets((prev) => [t, ...prev]);
      setSubject('');
      setMessage('');
      setNotice(
        `Solicitud registrada (#${t.id.slice(0, 8)}). ${
          t.email_delivery_mode === 'smtp'
            ? 'Notificación enviada por correo SMTP al equipo de soporte.'
            : 'Registrada en Urraka (configura SMTP_* para despacho real por correo).'
        }`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error enviando solicitud de soporte');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('security')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                tab === 'security' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Cuenta, Email y 2FA
            </button>
            <button
              type="button"
              onClick={() => setTab('support')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold ${
                tab === 'support' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              Ayuda y Soporte
            </button>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs">
              {notice}
            </div>
          )}
          {err && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{err}</div>
          )}

          {tab === 'security' && (
            <div className="space-y-5">
              {/* Email Verification */}
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <MailCheck className="w-4 h-4 text-cyan-400" />
                    Verificación de Correo Electrónico
                  </div>
                  {user.email_verified ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verificado
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[11px] font-bold">
                      Pendiente
                    </span>
                  )}
                </div>

                {!user.email_verified && (
                  <form onSubmit={handleVerifyEmail} className="space-y-2.5 text-xs">
                    {demoVerifyCode && (
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
                        Modo local sin SMTP configurado — tu código de verificación de prueba es:{' '}
                        <strong className="font-mono text-sm text-white">{demoVerifyCode}</strong>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        required
                        value={verifyCode}
                        onChange={(e) => setVerifyCode(e.target.value)}
                        placeholder="Código de 6 dígitos"
                        className="flex-1 px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
                      >
                        Verificar
                      </button>
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={busy}
                        className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                      >
                        Reenviar
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* 2FA / MFA TOTP */}
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-bold text-white flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Autenticación de Doble Factor (2FA / TOTP)
                    </div>
                    <p className="text-xs text-slate-400">
                      Compatible con Google Authenticator, Microsoft Authenticator, Authy o 1Password (RFC 6238).
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      user.mfa_enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {user.mfa_enabled ? 'ACTIVO' : 'INACTIVO'}
                  </span>
                </div>

                {!user.mfa_enabled && !mfaSetup && (
                  <button
                    type="button"
                    onClick={handleStartMfa}
                    disabled={busy}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                  >
                    {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Configurar Doble Factor (generar código QR)
                  </button>
                )}

                {mfaSetup && (
                  <form onSubmit={handleEnableMfa} className="space-y-4 text-xs">
                    <div className="flex flex-col sm:flex-row gap-4 items-center p-4 rounded-xl bg-slate-900 border border-slate-800">
                      <img
                        src={mfaSetup.qr_svg_data_uri}
                        alt="Código QR 2FA Urraka"
                        className="w-40 h-40 bg-white p-2 rounded-xl shrink-0"
                      />
                      <div className="space-y-2">
                        <div className="font-bold text-white">1. Escanea el QR con tu app autenticadora</div>
                        <p className="text-slate-400">O introduce manualmente esta clave secreta Base32:</p>
                        <div className="p-2 rounded bg-slate-950 border border-slate-800 font-mono text-cyan-300 break-all">
                          {mfaSetup.secret}
                        </div>
                        <div className="font-bold text-white pt-1">2. Confirma el código de 6 dígitos:</div>
                        <div className="flex gap-2">
                          <input
                            required
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value)}
                            placeholder="123456"
                            className="w-32 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-center text-white"
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold"
                          >
                            Activar 2FA
                          </button>
                        </div>
                      </div>
                    </div>
                  </form>
                )}

                {recoveryCodes.length > 0 && (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/40 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-amber-300">Códigos de recuperación (guárdalos ahora, solo se muestran una vez):</span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(recoveryCodes.join('\n'));
                          setCopiedRecovery(true);
                          setTimeout(() => setCopiedRecovery(false), 2000);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 text-amber-200"
                      >
                        {copiedRecovery ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        Copiar
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 font-mono text-white">
                      {recoveryCodes.map((c) => (
                        <div key={c} className="p-1.5 rounded bg-slate-950 text-center border border-slate-800">
                          {c}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {user.mfa_enabled && (
                  <form onSubmit={handleDisableMfa} className="pt-2 border-t border-slate-800 space-y-2 text-xs">
                    <div className="text-slate-400 font-semibold">Desactivar 2FA (requiere contraseña + código actual):</div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        required
                        type="password"
                        value={disablePass}
                        onChange={(e) => setDisablePass(e.target.value)}
                        placeholder="Contraseña actual"
                        className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-white"
                      />
                      <input
                        required
                        value={disableCode}
                        onChange={(e) => setDisableCode(e.target.value)}
                        placeholder="Código 2FA / recuperación"
                        className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 font-mono text-white"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-3 py-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-red-300 font-bold"
                      >
                        Desactivar 2FA
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-5">
              {supportInfo && (
                <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-100 space-y-1">
                  <div className="font-bold text-cyan-300">Canal oficial de Ayuda y Soporte Urraka</div>
                  <p>
                    Correo directo: <strong className="font-mono text-white">{supportInfo.support_email}</strong> ·{' '}
                    {supportInfo.sla_notice}
                  </p>
                </div>
              )}

              <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white"
                  >
                    <option value="soporte_tecnico">Soporte técnico / instalación</option>
                    <option value="normativa_auditoria">Duda sobre ENS / ISO 27001 / RGPD / NIS2</option>
                    <option value="licencia_selfhosted">Contratación / Licencia Self-Hosted</option>
                    <option value="incidente_seguridad">Reporte de incidente de seguridad</option>
                    <option value="privacidad_rgpd">Privacidad y derechos RGPD</option>
                  </select>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white"
                  >
                    <option value="low">Prioridad Baja</option>
                    <option value="medium">Prioridad Media</option>
                    <option value="high">Prioridad Alta</option>
                    <option value="urgent">Urgente</option>
                  </select>
                </div>
                <input
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto de tu consulta o incidencia"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white"
                />
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe en qué podemos ayudarte..."
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-700 text-white"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Enviar solicitud de soporte
                </button>
              </form>

              {tickets.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-800">
                  <div className="text-xs font-bold text-slate-300">Tickets recientes ({tickets.length})</div>
                  {tickets.map((t) => (
                    <div key={t.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-bold text-white">{t.subject}</span>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 uppercase text-[10px] font-bold">
                          {t.status} · {t.priority}
                        </span>
                      </div>
                      <p className="text-slate-400">{t.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
