import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  LifeBuoy,
  Loader2,
  MailCheck,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { api } from '../api';
import { AvatarCropModal } from './ui/AvatarCropModal';
import type { MFASetup, SupportTicket, Tenant, User } from '../types';

interface Props {
  open: boolean;
  initialTab: 'profile' | 'security' | 'support';
  user: User;
  tenant: Tenant | null;
  demoVerifyCode: string;
  onClose: () => void;
  onUserUpdated: (u: User) => void;
  onTenantUpdated?: (t: Tenant) => void;
  onAccountErased?: () => void;
  onDemoCodeReceived: (code: string) => void;
}

export const AccountSecurityAndSupportModal: React.FC<Props> = ({
  open,
  initialTab,
  user,
  tenant,
  demoVerifyCode,
  onClose,
  onUserUpdated,
  onTenantUpdated,
  onAccountErased,
  onDemoCodeReceived,
}) => {
  const [tab, setTab] = useState<'profile' | 'security' | 'support'>(initialTab);

  // Profile & password state
  const [profileName, setProfileName] = useState(user.full_name);
  const [companyName, setCompanyName] = useState(tenant?.name || user.organization);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteOrgToo, setDeleteOrgToo] = useState(false);
  const isCompanyManager = user.role === 'owner' || user.role === 'admin';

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
      setProfileName(user.full_name);
      setCompanyName(tenant?.name || user.organization);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowDeleteBox(false);
      setDeletePassword('');
      setDeleteConfirmText('');
      setDeleteOrgToo(false);
      setPendingAvatarFile(null);
      setNotice('');
      setErr('');
      api.getSupportInfo().then(setSupportInfo).catch(() => {});
      api.listSupportTickets().then(setTickets).catch(() => {});
    }
  }, [open, initialTab, user.full_name, user.organization, tenant?.name]);

  if (!open) return null;

  const userInitials = user.full_name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setNotice('');
    try {
      let updatedUser = user;
      if (profileName.trim() !== user.full_name) {
        updatedUser = await api.updateProfile(profileName.trim());
        onUserUpdated(updatedUser);
      }
      if (isCompanyManager && !user.is_platform_admin && companyName.trim() && companyName.trim() !== (tenant?.name || user.organization)) {
        const updatedTenant = await api.updateTenantName(companyName.trim());
        onTenantUpdated?.(updatedTenant);
        onUserUpdated({ ...updatedUser, organization: updatedTenant.name });
      }
      setNotice('Perfil actualizado correctamente.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'No se pudo actualizar el perfil');
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    setNotice('');
    setPendingAvatarFile(file);
    e.target.value = '';
  };

  const handleConfirmAvatarCrop = async (croppedFile: File) => {
    setAvatarBusy(true);
    setErr('');
    setNotice('');
    try {
      const updated = await api.uploadAvatar(croppedFile);
      onUserUpdated(updated);
      setPendingAvatarFile(null);
      setNotice('Imagen de perfil actualizada (recorte aplicado y optimizado a 128×128 sin EXIF).');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error subiendo la imagen de perfil');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarDelete = async () => {
    setAvatarBusy(true);
    setErr('');
    setNotice('');
    try {
      const updated = await api.deleteAvatar();
      onUserUpdated(updated);
      setNotice('Imagen de perfil eliminada.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error eliminando la imagen de perfil');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    if (newPassword !== confirmPassword) {
      setErr('La nueva contraseña y su confirmación no coinciden.');
      return;
    }
    setBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNotice('Contraseña cambiada correctamente.');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'No se pudo cambiar la contraseña');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMyAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setNotice('');
    if (deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR') {
      setErr('Escribe la palabra ELIMINAR para confirmar el borrado definitivo de tu cuenta.');
      return;
    }
    if (!deletePassword) {
      setErr('Introduce tu contraseña actual para confirmar el borrado.');
      return;
    }
    setBusy(true);
    try {
      await api.deleteMyAccount({
        password: deletePassword,
        delete_organization: user.role === 'owner' && deleteOrgToo,
      });
      onClose();
      onAccountErased?.();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'No se pudo eliminar la cuenta');
    } finally {
      setBusy(false);
    }
  };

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
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated rounded-2xl max-w-2xl w-full overflow-hidden animate-modal-in urraka-workspace-scope">
        <div className="flex items-center justify-between px-6 py-4 border-b border-line-subtle bg-surface-1/60">
          <div className="flex flex-wrap gap-1.5 bg-canvas p-1 rounded-xl border border-line-subtle">
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'profile'
                  ? 'bg-surface-3 text-white border border-line'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <UserIcon className="w-3.5 h-3.5" />
              Mi Perfil
            </button>
            <button
              type="button"
              onClick={() => setTab('security')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'security'
                  ? 'bg-surface-3 text-white border border-line'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Email y 2FA
            </button>
            <button
              type="button"
              onClick={() => setTab('support')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === 'support'
                  ? 'bg-surface-3 text-white border border-line'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              Ayuda y Soporte
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-3 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto">
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs animate-reveal-fade">
              {notice}
            </div>
          )}
          {err && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 border-l-2 border-l-red-400 text-red-200 text-xs animate-reveal-fade">
              {err}
            </div>
          )}

          {tab === 'profile' && (
            <div className="space-y-5 view-enter">
              {/* Avatar Block */}
              <div className="p-4 rounded-xl bg-canvas border border-line-subtle flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  {user.avatar_data ? (
                    <img
                      src={user.avatar_data}
                      alt={user.full_name}
                      className="w-16 h-16 rounded-2xl object-cover border border-white/10 shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-2xl bg-white/[0.06] border border-white/10 flex items-center justify-center font-mono text-lg font-bold text-slate-200 shrink-0">
                      {userInitials || 'U'}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{user.full_name}</div>
                    <div className="text-xs text-slate-400 truncate">{user.email}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      PNG, JPG o WebP · Se optimiza automáticamente a 128×128 sin metadatos EXIF.
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-accent cursor-pointer">
                    {avatarBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                    {user.avatar_data ? 'Cambiar foto' : 'Subir foto'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      disabled={avatarBusy}
                      onChange={handleAvatarUpload}
                    />
                  </label>
                  {user.avatar_data && (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={handleAvatarDelete}
                      className="p-2 rounded-xl bg-white/[0.04] hover:bg-red-500/15 text-slate-400 hover:text-red-300 transition-colors"
                      title="Quitar foto de perfil"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Profile & Company Details */}
              <form onSubmit={handleSaveProfile} className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-4">
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <UserIcon className="w-4 h-4 text-accent" />
                  Datos personales{isCompanyManager && !user.is_platform_admin ? ' y de empresa' : ''}
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-slate-400 mb-1.5">Nombre completo</label>
                    <input
                      required
                      minLength={2}
                      maxLength={120}
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="field-input w-full px-3 py-2 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1.5">Correo de acceso</label>
                    <input
                      disabled
                      value={user.email}
                      className="field-input w-full px-3 py-2 rounded-xl opacity-60 cursor-not-allowed"
                    />
                  </div>

                  {!user.is_platform_admin && (
                    <div className="sm:col-span-2">
                      <label className="flex items-center justify-between text-slate-400 mb-1.5">
                        <span className="inline-flex items-center gap-1.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-500" />
                          Nombre de la empresa
                        </span>
                        {!isCompanyManager && (
                          <span className="text-[10px] font-mono text-slate-500">Solo editable por Responsable/Admin</span>
                        )}
                      </label>
                      <input
                        disabled={!isCompanyManager}
                        minLength={2}
                        maxLength={160}
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        className={`field-input w-full px-3 py-2 rounded-xl ${
                          !isCompanyManager ? 'opacity-60 cursor-not-allowed' : ''
                        }`}
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Guardar cambios
                  </button>
                </div>
              </form>

              {/* Change Own Password */}
              <form onSubmit={handleChangePassword} className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-3.5">
                <div>
                  <div className="text-sm font-semibold text-white flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-emerald-400" />
                    Cambiar mi contraseña
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Mínimo 10 caracteres con mayúsculas, minúsculas, números y símbolo (hash Argon2id).
                  </p>
                </div>

                <div className="grid sm:grid-cols-3 gap-2.5 text-xs">
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Contraseña actual"
                    className="field-input px-3 py-2 rounded-xl"
                  />
                  <input
                    required
                    type="password"
                    minLength={10}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nueva contraseña"
                    className="field-input px-3 py-2 rounded-xl"
                  />
                  <input
                    required
                    type="password"
                    minLength={10}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Confirmar nueva"
                    className="field-input px-3 py-2 rounded-xl"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn-secondary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                    Actualizar contraseña
                  </button>
                </div>
              </form>

              {/* Danger Zone: Self-Service Account Erasure (Art. 17 RGPD) */}
              {!user.is_platform_admin && (
                <div className="p-4 rounded-xl bg-red-950/15 border border-red-500/25 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-red-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-400" />
                        Zona de peligro · Eliminar mi cuenta
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                        Derecho de Supresión / Olvido (Art. 17 RGPD): borra definitivamente tu cuenta, credenciales y anonimiza tus registros.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowDeleteBox((v) => !v)}
                      className="btn-tactile px-3 py-1.5 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-semibold"
                    >
                      {showDeleteBox ? 'Cancelar' : 'Eliminar cuenta'}
                    </button>
                  </div>

                  {showDeleteBox && (
                    <form onSubmit={handleDeleteMyAccount} className="pt-2 border-t border-red-500/20 space-y-3 text-xs animate-reveal-fade">
                      <div className="grid sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-slate-300 mb-1">Contraseña actual *</label>
                          <input
                            required
                            type="password"
                            autoComplete="current-password"
                            value={deletePassword}
                            onChange={(e) => setDeletePassword(e.target.value)}
                            placeholder="Tu contraseña actual"
                            className="field-input w-full px-3 py-2 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 mb-1">
                            Escribe <strong className="font-mono text-red-300">ELIMINAR</strong> para confirmar *
                          </label>
                          <input
                            required
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            placeholder="ELIMINAR"
                            className="field-input w-full px-3 py-2 rounded-xl font-mono uppercase"
                          />
                        </div>
                      </div>

                      {user.role === 'owner' && (
                        <label className="flex items-start gap-2 text-[11.5px] text-red-200/90 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={deleteOrgToo}
                            onChange={(e) => setDeleteOrgToo(e.target.checked)}
                            className="mt-0.5 rounded accent-red-500"
                          />
                          <span>
                            Eliminar también toda la empresa (<strong>{tenant?.name || user.organization}</strong>), sus auditorías y miembros.
                            <span className="text-slate-400"> (Si eres el único miembro, la empresa se eliminará automáticamente).</span>
                          </span>
                        </label>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={busy || deleteConfirmText.trim().toUpperCase() !== 'ELIMINAR' || !deletePassword}
                          className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-45 text-white text-xs font-bold"
                        >
                          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                          Confirmar borrado definitivo
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-5">
              {/* Email Verification */}
              <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-3">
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
                        className="field-input flex-1 px-3 py-2 rounded-xl font-mono"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-primary px-4 py-2 rounded-xl font-semibold"
                      >
                        Verificar
                      </button>
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={busy}
                        className="btn-secondary px-3 py-2 rounded-xl font-medium"
                      >
                        Reenviar
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* 2FA / MFA TOTP */}
              <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-4">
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
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
                  >
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Configurar Doble Factor (generar código QR)
                  </button>
                )}

                {mfaSetup && (
                  <form onSubmit={handleEnableMfa} className="space-y-4 text-xs">
                    <div className="flex flex-col sm:flex-row gap-4 items-center p-4 rounded-xl bg-surface-1 border border-line-subtle">
                      <img
                        src={mfaSetup.qr_svg_data_uri}
                        alt="Código QR 2FA Urraka"
                        className="w-40 h-40 bg-white p-2 rounded-xl shrink-0"
                      />
                      <div className="space-y-2">
                        <div className="font-semibold text-white">1. Escanea el QR con tu app autenticadora</div>
                        <p className="text-slate-400">O introduce manualmente esta clave secreta Base32:</p>
                        <div className="p-2 rounded-lg bg-canvas border border-line-subtle font-mono text-accent break-all">
                          {mfaSetup.secret}
                        </div>
                        <div className="font-semibold text-white pt-1">2. Confirma el código de 6 dígitos:</div>
                        <div className="flex gap-2">
                          <input
                            required
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value)}
                            placeholder="123456"
                            className="field-input w-32 px-3 py-2 rounded-xl font-mono text-center"
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="btn-accent px-4 py-2 rounded-xl font-bold"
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
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-amber-200"
                      >
                        {copiedRecovery ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        Copiar
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-2 font-mono text-white">
                      {recoveryCodes.map((c) => (
                        <div key={c} className="p-1.5 rounded-lg bg-canvas text-center border border-line-subtle">
                          {c}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {user.mfa_enabled && (
                  <form onSubmit={handleDisableMfa} className="pt-3 border-t border-line-subtle space-y-2 text-xs">
                    <div className="text-slate-400 font-medium">Desactivar 2FA (requiere contraseña + código actual):</div>
                    <div className="grid sm:grid-cols-3 gap-2">
                      <input
                        required
                        type="password"
                        value={disablePass}
                        onChange={(e) => setDisablePass(e.target.value)}
                        placeholder="Contraseña actual"
                        className="field-input px-3 py-2 rounded-xl"
                      />
                      <input
                        required
                        value={disableCode}
                        onChange={(e) => setDisableCode(e.target.value)}
                        placeholder="Código 2FA / recuperación"
                        className="field-input px-3 py-2 rounded-xl font-mono"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-tactile px-3 py-2 rounded-xl bg-red-500/12 hover:bg-red-500/20 border border-red-500/30 text-red-300 font-semibold"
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
                    className="field-input px-3 py-2 rounded-xl"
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
                    className="field-input px-3 py-2 rounded-xl"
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
                  className="field-input w-full px-3 py-2 rounded-xl"
                />
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe en qué podemos ayudarte..."
                  className="field-input w-full p-3 rounded-xl"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl font-semibold"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Enviar solicitud de soporte
                </button>
              </form>

              {tickets.length > 0 && (
                <div className="space-y-2.5 pt-3 border-t border-line-subtle">
                  <div className="font-mono text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                    Tickets recientes ({tickets.length})
                  </div>
                  {tickets.map((t) => {
                    const statusLabel =
                      t.status === 'resolved'
                        ? 'Resuelto'
                        : t.status === 'in_progress'
                          ? 'En curso'
                          : 'Abierto';
                    const statusCls =
                      t.status === 'resolved'
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : t.status === 'in_progress'
                          ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                          : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300';
                    const replies = t.replies || [];
                    return (
                      <div key={t.id} className="p-3.5 rounded-xl bg-canvas border border-line-subtle text-xs space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-[10px] text-slate-500">#{t.id.slice(0, 8).toUpperCase()}</span>
                            <span className="font-bold text-white truncate">{t.subject}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded-md border uppercase text-[10px] font-mono font-semibold ${statusCls}`}>
                            {statusLabel} · {t.priority}
                          </span>
                        </div>
                        <p className="text-slate-400 whitespace-pre-line leading-relaxed">{t.message}</p>

                        {replies.length > 0 && (
                          <div className="pt-2 border-t border-line-subtle space-y-2">
                            <div className="font-mono text-[10px] uppercase tracking-wider text-accent">
                              Respuestas de Soporte ({replies.length})
                            </div>
                            {replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="p-2.5 rounded-lg bg-surface-2/80 border border-line-subtle border-l-2 border-l-accent space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-[10px]">
                                  <span className="font-semibold text-white">{rep.author_name} · Soporte Urraka</span>
                                  <span className="font-mono text-slate-500">
                                    {new Date(rep.created_at).toLocaleString('es-ES', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                                <p className="text-slate-200 whitespace-pre-line leading-relaxed">{rep.message}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <AvatarCropModal
        file={pendingAvatarFile}
        saving={avatarBusy}
        onCancel={() => setPendingAvatarFile(null)}
        onConfirm={handleConfirmAvatarCrop}
      />
    </div>
  );
};
