import React, { useEffect, useState } from 'react';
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

export const SecurityShieldTab: React.FC<Props> = ({ auditId, storageConfig, readOnly }) => {
  const [subTab, setSubTab] = useState<'email' | 'tech' | 'config'>('email');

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

  const handleLocalHostCheck = async () => {
    setLocalBusy(true);
    setErr('');
    try {
      const posture = await api.getLocalHostPosture(agentUrl);
      setHostPosture(posture);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error consultando Agente Local');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleLocalSecretCheck = async () => {
    setLocalBusy(true);
    setErr('');
    try {
      const res = await api.scanLocalSecretHygiene(agentUrl, secretScanDir);
      setSecretResult(res);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Error en auditoría local de secretos');
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubTab('email')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition ${
            subTab === 'email'
              ? 'bg-cyan-500 text-slate-950 border-cyan-400'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600'
          }`}
        >
          <MailWarning className="w-4 h-4" />
          1. Revisar Correos Sospechosos
        </button>
        <button
          type="button"
          onClick={() => setSubTab('tech')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition ${
            subTab === 'tech'
              ? 'bg-cyan-500 text-slate-950 border-cyan-400'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600'
          }`}
        >
          <Radar className="w-4 h-4" />
          2. Revisar Puertos y Red
        </button>
        <button
          type="button"
          onClick={() => setSubTab('config')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold border transition ${
            subTab === 'config'
              ? 'bg-cyan-500 text-slate-950 border-cyan-400'
              : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-600'
          }`}
        >
          <FileCode2 className="w-4 h-4" />
          3. Configuraciones de Servidor (SSH, Nginx, Docker, .env)
        </button>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 text-xs">{err}</div>}

      {/* SUBTAB 1: EMAIL ANTI-PHISHING SHIELD */}
      {subTab === 'email' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Manual / EML inspector */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <MailWarning className="w-5 h-5 text-amber-400" />
                    Inspeccionar Correo Sospechoso (.eml o texto)
                  </h2>
                  <p className="text-xs text-slate-400">
                    Verifica SPF/DKIM/DMARC, suplantación de marca, enlaces engañosos y adjuntos peligrosos.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadSamplePhishing}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs font-semibold"
                  >
                    Cargar phishing de ejemplo
                  </button>
                  {!readOnly && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-semibold cursor-pointer">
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
                    className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    value={replyTo}
                    onChange={(e) => setReplyTo(e.target.value)}
                    placeholder="Responder a (Reply-To, opcional)"
                    className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                </div>
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Asunto del correo"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <textarea
                  rows={2}
                  value={headersText}
                  onChange={(e) => setHeadersText(e.target.value)}
                  placeholder="Cabeceras (Authentication-Results / SPF / DKIM / DMARC, opcional)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
                <textarea
                  rows={4}
                  value={bodyText}
                  onChange={(e) => setBodyText(e.target.value)}
                  placeholder="Cuerpo del mensaje sospechoso..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <input
                  value={attachmentsText}
                  onChange={(e) => setAttachmentsText(e.target.value)}
                  placeholder="Nombres de adjuntos separados por coma (ej. factura.pdf.exe)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                {!readOnly && (
                  <button
                    type="submit"
                    disabled={emailBusy}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                  >
                    {emailBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Analizar correo con Nerdix
                  </button>
                )}
              </form>
            </div>

            {/* IMAP/TLS Read-Only Mailbox Connector */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Server className="w-5 h-5 text-cyan-400" />
                  Conectar Buzón de Correo (IMAP/TLS Solo Lectura)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Revisa los últimos 10 correos en modo estrictamente <strong>solo lectura</strong> (no guarda tu contraseña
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
                    className="col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                  />
                  <input
                    type="number"
                    value={imapPort}
                    onChange={(e) => setImapPort(Number(e.target.value))}
                    className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                  />
                </div>
                <input
                  required
                  type="email"
                  value={imapUser}
                  onChange={(e) => setImapUser(e.target.value)}
                  placeholder="buzon@empresa.es"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <input
                  required
                  type="password"
                  value={imapPass}
                  onChange={(e) => setImapPass(e.target.value)}
                  placeholder="Contraseña de Aplicación (App Password)"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <p className="text-[11px] text-slate-400">
                  Gmail: usa <code>imap.gmail.com:993</code> + Contraseña de Aplicación (2FA). Outlook: <code>outlook.office365.com:993</code>.
                </p>
                {!readOnly && (
                  <button
                    type="submit"
                    disabled={imapBusy}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold"
                  >
                    {imapBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                    Escanear buzón (solo lectura)
                  </button>
                )}
              </form>
            </div>
          </div>

          {/* Alerts list */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white">Historial de Alertas de Correo ({alerts.length})</h3>
            {alerts.map((al) => (
              <div
                key={al.id}
                className={`p-5 rounded-2xl border space-y-3 text-xs ${
                  al.verdict === 'phishing'
                    ? 'bg-red-500/5 border-red-500/40'
                    : al.verdict === 'suspicious'
                      ? 'bg-amber-500/5 border-amber-500/40'
                      : 'bg-emerald-500/5 border-emerald-500/30'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-white">{al.subject}</div>
                    <div className="text-slate-400">
                      De: {al.sender_display || 'Desconocido'} {al.reply_to ? `· Reply-To: ${al.reply_to}` : ''} · origen: {al.source}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-white">Riesgo: {al.risk_score}/100</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold uppercase text-[11px] ${
                        al.verdict === 'phishing'
                          ? 'bg-red-500/20 text-red-300'
                          : al.verdict === 'suspicious'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {al.verdict}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">SPF: {al.auth_status.spf || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">DKIM: {al.auth_status.dkim || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">DMARC: {al.auth_status.dmarc || 'unknown'}</span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-cyan-300">
                    Controles: {al.mapped_controls.join(', ')}
                  </span>
                </div>

                <p className="text-slate-200 leading-relaxed">{al.nerdix_explanation}</p>

                {al.indicators.length > 0 && (
                  <ul className="space-y-1 text-slate-300">
                    {al.indicators.map((ind, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="uppercase">{ind.code}:</strong> {ind.detail}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 text-emerald-200">
                  <strong>Acción recomendada:</strong> {al.recommended_action}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 2: DEFENSIVE TECHNICAL AUDIT (PORTS / CVE PATCH VERIFICATION + LOCAL AGENT) */}
      {subTab === 'tech' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Authorized Service/Port/Version Analyzer */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white flex items-center gap-2">
                    <Network className="w-5 h-5 text-cyan-400" />
                    Análisis Defensivo de Puertos, Versiones y Parches CVE
                  </h2>
                  <p className="text-xs text-slate-400">
                    Pega la salida de un inventario autorizado (<code>nmap -sV</code> o lista <code>puerto servicio versión</code>)
                    para detectar exposición, CVEs de referencia y comandos defensivos de verificación de parches.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInventoryText(SAMPLE_NMAP)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-xs font-semibold"
                >
                  Cargar inventario de ejemplo
                </button>
              </div>

              <form onSubmit={handleAnalyzeTech} className="space-y-3">
                <input
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="Nombre del activo / servidor auditado"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                />
                <textarea
                  rows={6}
                  required
                  value={inventoryText}
                  onChange={(e) => setInventoryText(e.target.value)}
                  placeholder="Ej: 22/tcp open ssh OpenSSH 8.9p1&#10;80/tcp open http Apache httpd 2.4.49&#10;3306/tcp open mysql MySQL 5.7.38"
                  className="w-full p-3 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
                <button
                  type="submit"
                  disabled={techBusy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-bold"
                >
                  {techBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  Analizar exposición y parches con Nerdix
                </button>
              </form>
            </div>

            {/* Read-Only Local Agent Host & Secret Hygiene */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-emerald-400" />
                  Inspección Defensiva Local (Solo Lectura vía Agente)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Comprueba puertos en escucha en este equipo y busca contraseñas/tokens expuestos en archivos de configuración
                  (los valores se redactan localmente).
                </p>
              </div>

              <input
                value={agentUrl}
                onChange={(e) => setAgentUrl(e.target.value)}
                placeholder="http://127.0.0.1:8787"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
              />

              <button
                type="button"
                disabled={localBusy}
                onClick={handleLocalHostCheck}
                className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-bold"
              >
                1. Comprobar puertos en escucha de este equipo
              </button>

              <div className="flex gap-2">
                <input
                  value={secretScanDir}
                  onChange={(e) => setSecretScanDir(e.target.value)}
                  placeholder="Carpeta local a auditar (ej. . o C:\mi-proyecto)"
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
                <button
                  type="button"
                  disabled={localBusy}
                  onClick={handleLocalSecretCheck}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold whitespace-nowrap"
                >
                  2. Auditar secretos
                </button>
              </div>

              {hostPosture && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
                  <div className="font-bold text-white">
                    {hostPosture.hostname} ({hostPosture.os})
                  </div>
                  <div className="text-slate-300">
                    Puertos escuchando: <strong>{hostPosture.total_listening_ports}</strong> · Expuestos en red (0.0.0.0):{' '}
                    <strong className="text-amber-300">{hostPosture.network_exposed_ports}</strong>
                  </div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {hostPosture.ports.slice(0, 14).map((p, idx) => (
                      <span
                        key={idx}
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                          p.exposed_network ? 'bg-amber-500/20 text-amber-200' : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {p.bind}:{p.port}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {secretResult && (
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    {secretResult.exposures_found === 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-400" />
                    )}
                    {secretResult.scanned_files} archivo(s) escaneado(s) · {secretResult.exposures_found} posible(s) secreto(s)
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
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-white">
                  Resultado Defensivo: {techResult.asset_name} ({techResult.services_parsed} servicios · {techResult.findings_count} hallazgos)
                </h3>
                <span className="text-xs font-mono text-amber-300">
                  Críticos: {techResult.critical_count} · Altos: {techResult.high_count}
                </span>
              </div>
              <p className="text-xs text-slate-200 p-3.5 rounded-xl bg-slate-950 border border-slate-800 leading-relaxed">
                {techResult.nerdix_summary}
              </p>
              <div className="space-y-3">
                {techResult.findings.map((f, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 font-bold uppercase text-[10px]">
                          {f.severity}
                        </span>
                        <span className="font-mono font-bold text-cyan-300">Puerto {f.port}</span>
                        <span className="font-semibold text-white">{f.service}</span>
                        <span className="text-slate-400">· {f.category}</span>
                      </div>
                      <span className="font-mono text-[11px] text-emerald-300">{f.mapped_controls.join(', ')}</span>
                    </div>
                    {f.cves.length > 0 && (
                      <div className="text-amber-300 font-mono text-[11px]">CVEs de referencia: {f.cves.join(' · ')}</div>
                    )}
                    <p className="text-slate-300">{f.detail}</p>
                    <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 font-mono text-[11px] text-cyan-200">
                      <strong>Cómo comprobar si está parcheado:</strong> {f.patch_verification}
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

      {subTab === 'config' && <ConfigAuditorPanel storageConfig={storageConfig} />}
    </div>
  );
};
