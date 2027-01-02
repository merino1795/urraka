import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCode2,
  KeyRound,
  Loader2,
  MailWarning,
  Network,
  Radar,
  Server,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import { ConfigAuditorPanel } from './ConfigAuditorPanel';
import type {
  EmailAlert,
  LocalHostPosture,
  LocalSecretScanResult,
  TechAuditResult,
  TenantStorageConfig,
} from '../types';

interface Props {
  auditId: string | null;
  storageConfig: TenantStorageConfig | null;
  readOnly: boolean;
}

const SAMPLE_PHISHING_HEADERS =
  'Authentication-Results: mx.empresa.es; spf=fail (sender IP 185.220.101.9); dkim=none; dmarc=fail\nReturn-Path: <bounce@verificacion-segura.xyz>';
const SAMPLE_PHISHING_BODY =
  'AVISO URGENTE: Su cuenta bancaria corporativa ha sido suspendida temporalmente por actividad inusual.\n' +
  'Debe verificar su identidad en menos de 24 horas o se bloquearán las transferencias:\n' +
  'http://185.220.101.9/santander-login-verify\n' +
  'Adjuntamos factura pendiente en factura_urgente.pdf.exe';

const SAMPLE_NMAP = `21/tcp open ftp vsftpd 3.0.3
22/tcp open ssh OpenSSH 8.9p1 Ubuntu 3ubuntu0.1
23/tcp open telnet Linux telnetd
80/tcp open http Apache httpd 2.4.49
445/tcp open microsoft-ds Samba 4.13.5
3306/tcp open mysql MySQL 5.7.38
6379/tcp open redis Redis 6.2.6`;

const SUBTAB_ORDER = ['email', 'tech', 'config'] as const;

export const SecurityShieldTab: React.FC<Props> = ({ auditId, storageConfig, readOnly }) => {
  const [subTab, setSubTab] = useState<'email' | 'tech' | 'config'>('email');
  const [displayedSubTab, setDisplayedSubTab] = useState<'email' | 'tech' | 'config'>('email');
  const [subPhase, setSubPhase] = useState<'idle' | 'exiting' | 'entering'>('idle');
  const [subDir, setSubDir] = useState<1 | -1>(1);
  const subExitTimer = useRef<number | null>(null);
  const subEnterTimer = useRef<number | null>(null);

  const switchSubTab = (next: 'email' | 'tech' | 'config') => {
    if (next === subTab && next === displayedSubTab) return;
    const dir: 1 | -1 = SUBTAB_ORDER.indexOf(next) >= SUBTAB_ORDER.indexOf(displayedSubTab) ? 1 : -1;
    setSubTab(next);
    setSubDir(dir);
    if (subExitTimer.current) window.clearTimeout(subExitTimer.current);
    if (subEnterTimer.current) window.clearTimeout(subEnterTimer.current);
    setSubPhase('exiting');
    subExitTimer.current = window.setTimeout(() => {
      setDisplayedSubTab(next);
      setSubPhase('entering');
      subEnterTimer.current = window.setTimeout(() => setSubPhase('idle'), 500);
    }, 260);
  };

  useEffect(() => {
    return () => {
      if (subExitTimer.current) window.clearTimeout(subExitTimer.current);
      if (subEnterTimer.current) window.clearTimeout(subEnterTimer.current);
    };
  }, []);

  // Email Shield state
  const [alerts, setAlerts] = useState<EmailAlert[]>([]);
  const [subject, setSubject] = useState('');
  const [sender, setSender] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [headersText, setHeadersText] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [attachmentsText, setAttachmentsText] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);

  // IMAP Read-Only state
  const [imapHost, setImapHost] = useState('imap.gmail.com');
  const [imapPort, setImapPort] = useState(993);
  const [imapUser, setImapUser] = useState('');
  const [imapPass, setImapPass] = useState('');
  const [imapBusy, setImapBusy] = useState(false);

  // Defensive Tech Audit state
  const [assetName, setAssetName] = useState('Servidor Web + BD Corporativo');
  const [inventoryText, setInventoryText] = useState('');
  const [techResult, setTechResult] = useState<TechAuditResult | null>(null);
  const [techBusy, setTechBusy] = useState(false);

  // Local Agent read-only checks
  const [agentUrl, setAgentUrl] = useState(storageConfig?.local_agent_url || 'http://127.0.0.1:8787');
  const [hostPosture, setHostPosture] = useState<LocalHostPosture | null>(null);
  const [secretScanDir, setSecretScanDir] = useState('.');
  const [secretResult, setSecretResult] = useState<LocalSecretScanResult | null>(null);
  const [localBusy, setLocalBusy] = useState(false);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api.listEmailAlerts().then(setAlerts).catch(() => {});
  }, []);

  const loadSamplePhishing = () => {
    setSubject('URGENTE: Cuenta corporativa suspendida - Verificar en 24 horas');
    setSender('Banco Santander Empresas <alertas@santander-soporte.xyz>');
    setReplyTo('soporte-cobros@mail-externo.top');
    setHeadersText(SAMPLE_PHISHING_HEADERS);
    setBodyText(SAMPLE_PHISHING_BODY);
    setAttachmentsText('factura_urgente.pdf.exe');
  };

  const handleAnalyzeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailBusy(true);
    setErr('');
    setMsg('');
    try {
      const att = attachmentsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const alert = await api.analyzeManualEmail({
        subject,
        sender,
        reply_to: replyTo,
        headers_text: headersText,
        body_text: bodyText,
        attachments: att,
        audit_id: auditId,
      });
      setAlerts((prev) => [alert, ...prev]);
      setMsg(`Correo analizado por Nerdix: puntuación ${alert.risk_score}/100 (${alert.verdict.toUpperCase()}).`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error analizando correo');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleUploadEml = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEmailBusy(true);
    setErr('');
    try {
      const alert = await api.analyzeEmlFile(file, auditId);
      setAlerts((prev) => [alert, ...prev]);
      setMsg(`Archivo .eml analizado: riesgo ${alert.risk_score}/100 (${alert.verdict.toUpperCase()}).`);
      e.target.value = '';
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error procesando .eml');
    } finally {
      setEmailBusy(false);
    }
  };

  const handleImapScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setImapBusy(true);
    setErr('');
    setMsg('');
    try {
      const res = await api.scanImapMailbox({
        imap_host: imapHost,
        imap_port: imapPort,
        username: imapUser,
        password: imapPass,
        folder: 'INBOX',
        limit: 10,
        audit_id: auditId,
      });
      setImapPass('');
      if (res.alerts.length > 0) {
        setAlerts((prev) => [...res.alerts, ...prev]);
      }
      setMsg(
        `Buzón IMAP revisado en solo lectura: ${res.scanned_count} correos inspeccionados, ${res.suspicious_count} alerta(s) sospechosa(s).`
      );
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error conectando por IMAP/TLS');
    } finally {
      setImapBusy(false);
    }
  };

  const handleAnalyzeTech = async (e: React.FormEvent) => {
    e.preventDefault();
    setTechBusy(true);
    setErr('');
    try {
      const res = await api.analyzeServicesInventory(assetName, inventoryText);
      setTechResult(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error analizando inventario técnico');
    } finally {
      setTechBusy(false);
    }
  };

  const [localErr, setLocalErr] = useState('');

  const formatLocalAgentError = (e2: unknown, fallback: string) => {
    const raw = e2 instanceof Error ? e2.message : fallback;
    if (/failed to fetch|networkerror|load failed/i.test(raw) || agentUrl.includes('/v1')) {
      return (
        `No se pudo contactar con el Agente Local en «${agentUrl}». ` +
        `Asegúrate de tenerlo iniciado en tu PC (cd local-agent; uvicorn agent:app --port 8787) ` +
        `y de usar su URL (por defecto http://127.0.0.1:8787, NO la URL de LM Studio).`
      );
    }
    return raw;
  };

  const handleLocalHostCheck = async () => {
    setLocalBusy(true);
    setLocalErr('');
    setErr('');
    try {
      const posture = await api.getLocalHostPosture(agentUrl);
      setHostPosture(posture);
    } catch (e2) {
      setLocalErr(formatLocalAgentError(e2, 'Error consultando Agente Local'));
    } finally {
      setLocalBusy(false);
    }
  };

  const handleLocalSecretCheck = async () => {
    setLocalBusy(true);
    setLocalErr('');
    setErr('');
    try {
      const res = await api.scanLocalSecretHygiene(agentUrl, secretScanDir);
      setSecretResult(res);
    } catch (e2) {
      setLocalErr(formatLocalAgentError(e2, 'Error en auditoría local de secretos'));
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="inline-flex flex-wrap gap-1 bg-canvas p-1 rounded-xl border border-line-subtle">
        <button
          type="button"
          onClick={() => switchSubTab('email')}
          className={`btn-tactile inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
            subTab === 'email'
              ? 'bg-surface-3 text-white border-line'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-surface-2/60'
          }`}
        >
          <MailWarning className={`w-3.5 h-3.5 ${subTab === 'email' ? 'text-accent' : 'text-slate-500'}`} />
          1. Correos Sospechosos
        </button>
        <button
          type="button"
          onClick={() => switchSubTab('tech')}
          className={`btn-tactile inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
            subTab === 'tech'
              ? 'bg-surface-3 text-white border-line'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-surface-2/60'
          }`}
        >
          <Radar className={`w-3.5 h-3.5 ${subTab === 'tech' ? 'text-accent' : 'text-slate-500'}`} />
          2. Puertos y Red
        </button>
        <button
          type="button"
          onClick={() => switchSubTab('config')}
          className={`btn-tactile inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
            subTab === 'config'
              ? 'bg-surface-3 text-white border-line'
              : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-surface-2/60'
          }`}
        >
          <FileCode2 className={`w-3.5 h-3.5 ${subTab === 'config' ? 'text-accent' : 'text-slate-500'}`} />
          3. Configuraciones de Servidor
        </button>
      </div>

      {msg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 border-l-2 border-l-emerald-400 text-emerald-200 text-xs animate-reveal-fade">
          {msg}
        </div>
      )}
      {err && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 border-l-2 border-l-red-400 text-red-200 text-xs animate-reveal-fade">
          {err}
        </div>
      )}

      {/* Chained Horizontal Sub-Tab Stage */}
      <div
        key={displayedSubTab}
        className="substage-view"
        data-phase={subPhase}
        data-dir={subDir}
      >
      {/* SUBTAB 1: EMAIL ANTI-PHISHING SHIELD */}
      {displayedSubTab === 'email' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-5">
            {/* Manual / EML inspector */}
            <div className="lg:col-span-7 panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                    <MailWarning className="w-4 h-4 text-amber-400" />
                    Inspeccionar Correo Sospechoso (.eml o texto)
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Verifica SPF/DKIM/DMARC, suplantación de marca, enlaces engañosos y adjuntos peligrosos.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadSamplePhishing}
                    className="btn-secondary px-3 py-1.5 rounded-lg text-amber-200 border-amber-500/30 hover:border-amber-400/50 text-xs font-medium"
                  >
                    Cargar ejemplo
                  </button>
                  {!readOnly && (
                    <label className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-accent text-xs font-medium cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      Subir .eml
                      <input type="file" accept=".eml,.txt" className="hidden" onChange={handleUploadEml} />
                    </label>
                  )}
                </div>
              </div>

              <form onSubmit={handleAnalyzeEmail} className="space-y-3">
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <input
                    value={sender}
                    onChange={(e) => setSender(e.target.value)}
                    placeholder="Remitente (From)"
                    className="field-input px-3 py-2 rounded-xl text-xs"
                  />
                  <input
                    value={replyTo}
                    onChange={(e) => setReplyTo(e.target.value)}
                    placeholder="Responder a (Reply-To, opcional)"
                    className="field-input px-3 py-2 rounded-xl text-xs"
                  />
                </div>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto del correo"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                <textarea
                  rows={2}
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  placeholder="Cabeceras (Authentication-Results / SPF / DKIM / DMARC, opcional)"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs font-mono"
                />
                <textarea
                  rows={4}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Cuerpo del mensaje sospechoso..."
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                <input
                  value={attachmentsText}
                  onChange={(e) => setAttachmentsText(e.target.value)}
                  placeholder="Nombres de adjuntos separados por coma (ej. factura.pdf.exe)"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                {!readOnly && (
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
                  >
                    {emailBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Analizar correo con Nerdix
                  </button>
                )}
              </form>
            </div>

            {/* IMAP/TLS Read-Only Mailbox Connector */}
            <div className="lg:col-span-5 panel rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-accent" />
                  Buzón IMAP/TLS (Solo Lectura)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Revisa los últimos 10 correos en modo estrictamente <strong className="text-slate-200">solo lectura</strong> (no guarda tu contraseña
                  ni modifica mensajes) y genera alertas si detecta phishing.
                </p>
              </div>

              <form onSubmit={handleImapScan} className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <input
                    required
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                    placeholder="imap.gmail.com"
                    className="field-input col-span-2 px-3 py-2 rounded-xl text-xs font-mono"
                  />
                  <input
                    type="number"
                    value={imapPort}
                    onChange={(e) => setImapPort(Number(e.target.value))}
                    className="field-input px-3 py-2 rounded-xl text-xs font-mono"
                  />
                </div>
                <input
                  required
                  type="email"
                  value={imapUser}
                  onChange={(e) => setImapUser(e.target.value)}
                  placeholder="buzon@empresa.es"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                <input
                  required
                  type="password"
                  value={imapPass}
                  onChange={(e) => setImapPass(e.target.value)}
                  placeholder="Contraseña de Aplicación (App Password)"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                <p className="text-[11px] text-slate-400">
                  Gmail: <code className="font-mono text-slate-300">imap.gmail.com:993</code> + App Password (2FA). Outlook: <code className="font-mono text-slate-300">outlook.office365.com:993</code>.
                </p>
                {!readOnly && (
                  <button
                    type="submit"
                    disabled={imapBusy}
                    className="btn-accent w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-bold"
                  >
                    {imapBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Escanear buzón (solo lectura)
                  </button>
                )}
              </form>
            </div>
          </div>

          {/* Alerts list */}
          <div className="space-y-3">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Historial de Alertas de Correo ({alerts.length})
            </h3>
            {alerts.map((al) => (
              <div
                key={al.id}
                className={`panel p-5 rounded-2xl border-l-2 space-y-3 text-xs ${
                  al.verdict === 'phishing'
                    ? 'border-l-red-400'
                    : al.verdict === 'suspicious'
                      ? 'border-l-amber-400'
                      : 'border-l-emerald-400'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-sm text-white">{al.subject}</div>
                    <div className="text-slate-400">
                      De: {al.sender_display || 'Desconocido'} {al.reply_to ? `· Reply-To: ${al.reply_to}` : ''} · origen: {al.source}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-white tabular-nums">Riesgo: {al.risk_score}/100</span>
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono font-semibold uppercase text-[10px] border ${
                        al.verdict === 'phishing'
                          ? 'bg-red-500/15 border-red-500/30 text-red-300'
                          : al.verdict === 'suspicious'
                            ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                            : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      }`}
                    >
                      {al.verdict}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle">SPF: {al.auth_status.spf || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle">DKIM: {al.auth_status.dkim || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle">DMARC: {al.auth_status.dmarc || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-canvas border border-line-subtle text-accent">
                    Controles: {al.mapped_controls.join(', ')}
                  </span>
                </div>

                <p className="text-slate-300 leading-relaxed">{al.nerdix_explanation}</p>

                {al.indicators.length > 0 && (
                  <ul className="space-y-1 text-slate-300">
                    {al.indicators.map((ind, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="uppercase font-mono text-[11px]">{ind.code}:</strong> {ind.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="p-3 rounded-xl bg-canvas border border-line-subtle text-emerald-200">
                  <strong>Acción recomendada:</strong> {al.recommended_action}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DEFENSIVE TECHNICAL AUDIT */}
      {displayedSubTab === 'tech' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-5">
            {/* Authorized Service/Port/Version Analyzer */}
            <div className="lg:col-span-7 panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                    <Network className="w-4 h-4 text-accent" />
                    Análisis Defensivo de Puertos, Versiones y CVE
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Pega la salida de un inventario autorizado (<code className="font-mono text-slate-300">nmap -sV</code> o lista <code className="font-mono text-slate-300">puerto servicio versión</code>)
                    para detectar exposición, CVEs y verificación de parches.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInventoryText(SAMPLE_NMAP)}
                  className="btn-secondary px-3 py-1.5 rounded-lg text-accent text-xs font-medium"
                >
                  Cargar ejemplo
                </button>
              </div>

              <form onSubmit={handleAnalyzeTech} className="space-y-3">
                <input
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="Nombre del activo / servidor auditado"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs"
                />
                <textarea
                  rows={6}
                  required
                  value={inventoryText}
                  onChange={(e) => setInventoryText(e.target.value)}
                  placeholder="Ej: 22/tcp open ssh OpenSSH 8.9p1&#10;80/tcp open http Apache httpd 2.4.49&#10;3306/tcp open mysql MySQL 5.7.38"
                  className="field-input w-full p-3 rounded-xl text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={techBusy}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  {techBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Analizar exposición y parches con Nerdix
                </button>
              </form>
            </div>

            {/* Read-Only Local Agent Host & Secret Hygiene */}
            <div className="lg:col-span-5 panel rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-400" />
                  Inspección Local (Agente Solo Lectura)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                  Comprueba puertos en escucha en este equipo y busca contraseñas/tokens expuestos en archivos de configuración
                  (los valores se redactan localmente).
                </p>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  URL del Agente Local Urraka <span className="text-slate-500">(puerto 8787 · distinto de LM Studio)</span>
                </label>
                <input
                  value={agentUrl}
                  onChange={(e) => setAgentUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8787"
                  className="field-input w-full px-3 py-2 rounded-xl text-xs font-mono"
                />
              </div>

              {localErr && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 border-l-2 border-l-amber-400 text-amber-200 text-[11.5px] leading-relaxed animate-reveal-fade">
                  {localErr}
                </div>
              )}

              <button
                type="button"
                disabled={localBusy}
                onClick={handleLocalHostCheck}
                className="btn-secondary w-full py-2 rounded-xl text-accent text-xs font-semibold"
              >
                1. Comprobar puertos en escucha de este equipo
              </button>

              <div className="flex gap-2">
                <input
                  value={secretScanDir}
                  onChange={(e) => setSecretScanDir(e.target.value)}
                  placeholder="Carpeta local a auditar (ej. . o C:\mi-proyecto)"
                  className="field-input flex-1 px-3 py-2 rounded-xl text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={localBusy}
                  onClick={handleLocalSecretCheck}
                  className="btn-accent px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap"
                >
                  2. Auditar secretos
                </button>
              </div>

              {hostPosture && (
                <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle text-xs space-y-1.5 animate-reveal-fade">
                  <div className="font-semibold text-white">
                    {hostPosture.hostname} ({hostPosture.os})
                  </div>
                  <div className="text-slate-300 tabular-nums">
                    Puertos escuchando: <strong>{hostPosture.total_listening_ports}</strong> · Expuestos (0.0.0.0):{' '}
                    <strong className="text-amber-300">{hostPosture.network_exposed_ports}</strong>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {hostPosture.ports.slice(0, 14).map((p, idx) => (
                      <span
                        key={idx}
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                          p.exposed_network
                            ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                            : 'bg-surface-2 border-line-subtle text-slate-400'
                        }`}
                      >
                        {p.bind}:{p.port}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {secretResult && (
                <div className="p-3.5 rounded-xl bg-canvas border border-line-subtle text-xs space-y-1.5 animate-reveal-fade">
                  <div className="flex items-center gap-1.5 font-semibold text-white tabular-nums">
                    {secretResult.exposures_found === 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-400" />
                    )}
                    {secretResult.scanned_files} archivo(s) · {secretResult.exposures_found} posible(s) secreto(s)
                  </div>
                  {secretResult.exposures.slice(0, 6).map((ex, idx) => (
                    <div key={idx} className="font-mono text-[11px] text-amber-200 break-all">
                      {ex.file}:{ex.line} [{ex.type}] → {ex.redacted_preview}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Tech audit results */}
          {techResult && (
            <div className="panel rounded-2xl p-6 space-y-4 animate-reveal-up">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-white">
                  Resultado Defensivo: {techResult.asset_name}
                </h3>
                <span className="text-xs font-mono text-amber-300 tabular-nums">
                  {techResult.services_parsed} servicios · Críticos: {techResult.critical_count} · Altos: {techResult.high_count}
                </span>
              </div>
              <p className="text-xs text-slate-300 p-3.5 rounded-xl bg-canvas border border-line-subtle leading-relaxed">
                {techResult.nerdix_summary}
              </p>
              <div className="space-y-3">
                {techResult.findings.map((f, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-red-500/15 border border-red-500/30 text-red-300 font-mono font-semibold uppercase text-[10px]">
                          {f.severity}
                        </span>
                        <span className="font-mono font-semibold text-accent">Puerto {f.port}</span>
                        <span className="font-semibold text-white">{f.service}</span>
                        <span className="text-slate-400">· {f.category}</span>
                      </div>
                      <span className="font-mono text-[11px] text-emerald-300">{f.mapped_controls.join(', ')}</span>
                    </div>
                    {f.cves.length > 0 && (
                      <div className="text-amber-300 font-mono text-[11px]">CVEs: {f.cves.join(' · ')}</div>
                    )}
                    <p className="text-slate-300">{f.detail}</p>
                    <div className="p-2.5 rounded-lg bg-surface-1 border border-line-subtle font-mono text-[11px] text-slate-200">
                      <strong className="text-accent">Verificación de parche:</strong> {f.patch_verification}
                    </div>
                    <p className="text-emerald-200">
                      <strong>Remediación:</strong> {f.remediation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {displayedSubTab === 'config' && <ConfigAuditorPanel storageConfig={storageConfig} />}
      </div>
    </div>
  );
};
