import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Cpu,
  ExternalLink,
  GraduationCap,
  Laptop,
  Loader2,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AIMode, AIProviderType, AITestConnectionResponse, UserAIConfig } from '../types';

interface Props {
  open: boolean;
  isLoginPrompt: boolean;
  currentConfig: UserAIConfig | null;
  onClose: () => void;
  onSaved: (cfg: UserAIConfig) => void;
}

export const AIConnectionModal: React.FC<Props> = ({
  open,
  isLoginPrompt,
  currentConfig,
  onClose,
  onSaved,
}) => {
  const [mode, setMode] = useState<AIMode>('builtin');
  const [provider, setProvider] = useState<AIProviderType>('builtin');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [promptOnLogin, setPromptOnLogin] = useState(true);

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<AITestConnectionResponse | null>(null);
  const [error, setError] = useState('');
  const [showGuide, setShowGuide] = useState(false);
  const [guideTab, setGuideTab] = useState<'ollama' | 'lmstudio' | 'gemini' | 'openai' | 'train'>('ollama');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const NERDIX_SYSTEM_PROMPT = `Eres Nerdix, auditor sénior de ciberseguridad experto en ENS (RD 311/2022), ISO/IEC 27001:2022, RGPD/LOPDGDD y Directiva NIS2.
Reglas obligatorias:
1. Responde siempre en español técnico formal, claro y accionable.
2. Nunca inventes artículos legales ni supongas cumplimiento si no hay evidencias verificables.
3. Mantén anonimizado cualquier dato personal (PII) o secreto ([EMAIL_REDACTED], [DNI_NIE_REDACTED]).
4. Prioriza brechas según criticidad (Crítica <=30d, Alta <=60d, Media <=90d) indicando qué evidencia concreta falta.`;

  useEffect(() => {
    if (currentConfig) {
      setMode(currentConfig.mode);
      setProvider(currentConfig.provider);
      setEndpointUrl(currentConfig.endpoint_url);
      setModelName(currentConfig.model_name);
      // Only default prompt_on_login to true for local AI; builtin/online shouldn't nag on login
      setPromptOnLogin(currentConfig.mode === 'local' ? currentConfig.prompt_on_login : false);
      setApiKey('');
      setTestResult(null);
      setError('');
    }
  }, [currentConfig, open]);

  if (!open) return null;

  const handleModeChange = (nextMode: AIMode) => {
    setMode(nextMode);
    setTestResult(null);
    setError('');
    if (nextMode === 'builtin') {
      setProvider('builtin');
      setEndpointUrl('');
      setModelName('');
      setPromptOnLogin(false);
    } else if (nextMode === 'local') {
      setProvider(provider === 'lmstudio' ? 'lmstudio' : 'ollama');
      if (!endpointUrl) setEndpointUrl('http://127.0.0.1:11434');
      if (!modelName) setModelName('llama3.1');
      setPromptOnLogin(true);
    } else {
      setProvider(provider === 'openai' || provider === 'openai_compatible' ? provider : 'gemini');
      if (!modelName) setModelName('gemini-2.5-flash');
      setPromptOnLogin(false);
    }
  };

  const validateEndpointUrl = (rawUrl: string, targetMode: AIMode, targetProvider: AIProviderType): string | null => {
    if (targetMode === 'builtin' || targetProvider === 'builtin' || targetProvider === 'gemini' || targetProvider === 'openai') {
      return null;
    }
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      return 'Introduce la URL del servidor de IA antes de continuar.';
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return 'La URL del servidor de IA no tiene un formato válido (ej. https://... o http://127.0.0.1:11434).';
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'Solo se permiten protocolos http:// o https://.';
    }
    if (targetMode === 'online' && parsed.protocol !== 'https:') {
      return 'Los proveedores de IA online deben usar obligatoriamente HTTPS (https://).';
    }
    if (parsed.username || parsed.password) {
      return 'No incluyas credenciales en la URL; utiliza el campo API Key.';
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const blockedHosts = new Set([
      '169.254.169.254',
      'metadata.google.internal',
      'metadata.goog',
      '100.100.100.200',
      '169.254.170.2',
      '0.0.0.0',
      '::',
    ]);
    if (blockedHosts.has(host) || host.endsWith('.internal') || host.startsWith('169.254.')) {
      return 'Destino bloqueado por protección anti-SSRF (metadatos cloud / link-local).';
    }
    if (
      targetMode === 'online' &&
      (host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host))
    ) {
      return 'Los proveedores de IA online no pueden apuntar a localhost ni IPs privadas.';
    }
    return null;
  };

  const handleTest = async () => {
    const validationErr = validateEndpointUrl(endpointUrl, mode, provider);
    if (validationErr) {
      setError(validationErr);
      setTestResult(null);
      return;
    }
    setTesting(true);
    setError('');
    setTestResult(null);
    try {
      const res = await api.testAIConnection({
        mode,
        provider,
        endpoint_url: endpointUrl,
        model_name: modelName,
        api_key: apiKey || undefined,
      });
      setTestResult(res);
      if (res.detected_models.length > 0 && !modelName) {
        setModelName(res.detected_models[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al probar conexión');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const validationErr = validateEndpointUrl(endpointUrl, mode, provider);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await api.saveAIConfig({
        mode,
        provider,
        endpoint_url: endpointUrl,
        model_name: modelName,
        api_key: apiKey || undefined,
        prompt_on_login: mode === 'builtin' ? false : mode === 'local' ? true : promptOnLogin,
      });
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración IA');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-reveal-fade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-elevated rounded-2xl max-w-2xl w-full overflow-hidden animate-modal-in">
        <div className="flex items-center justify-between px-6 py-4 border-b border-line-subtle bg-surface-1/60">
          <div className="flex items-center gap-3">
            <img src="/brand/nerdix-avatar.svg" alt="Nerdix IA" className="w-10 h-10 rounded-xl border border-line" />
            <div>
              <h2 className="font-display text-base font-bold text-white flex items-center gap-2">
                {isLoginPrompt ? 'Conectar a Nerdix (IA) para esta sesión' : 'Configuración de Nerdix (IA Local y Online)'}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                {isLoginPrompt
                  ? 'Confirma tu motor de IA o actualiza la IP dinámica de tu servidor local antes de empezar.'
                  : 'Elige si deseas usar tu propia IA local, una IA online (con API key cifrada) o el motor integrado.'}
              </p>
            </div>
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
          {/* Mode selector */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300">Selecciona cómo conectar a Nerdix:</span>
            <button
              type="button"
              onClick={() => {
                setShowGuide((prev) => !prev);
                setGuideTab(mode === 'online' ? 'gemini' : 'ollama');
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 hover:text-cyan-300 underline underline-offset-2"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {showGuide ? 'Ocultar guía paso a paso' : 'Ver instrucciones paso a paso (Local y Nube)'}
            </button>
          </div>

          {showGuide && (
            <div className="p-4 rounded-xl bg-canvas border border-line-subtle space-y-3 text-xs animate-reveal-fade">
              <div className="flex flex-wrap gap-1.5 border-b border-line-subtle pb-2.5">
                {[
                  { id: 'ollama' as const, label: '1. Ollama (Local)' },
                  { id: 'lmstudio' as const, label: '2. LM Studio (Local)' },
                  { id: 'gemini' as const, label: '3. Google Gemini (Nube)' },
                  { id: 'openai' as const, label: '4. OpenAI / Groq (Nube)' },
                  { id: 'train' as const, label: '5. Entrenar / Especializar Nerdix' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGuideTab(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition-colors btn-tactile ${
                      guideTab === tab.id
                        ? 'bg-surface-3 text-white border border-line'
                        : 'bg-surface-1 text-slate-400 hover:text-white hover:bg-surface-2 border border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {guideTab === 'ollama' && (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    Descarga e instala Ollama gratis desde{' '}
                    <a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline inline-flex items-center gap-0.5">
                      ollama.com/download <ExternalLink className="w-3 h-3" />
                    </a>
                    .
                  </li>
                  <li>
                    Abre una terminal y descarga un modelo recomendado para español técnico:{' '}
                    <code className="px-1.5 py-0.5 rounded bg-surface-2 text-accent font-mono">ollama pull qwen2.5:7b</code> o{' '}
                    <code className="px-1.5 py-0.5 rounded bg-surface-2 text-accent font-mono">ollama pull llama3.1</code>.
                  </li>
                  <li>
                    <strong>Si Urraka está en tu mismo PC:</strong> pon URL <code className="text-cyan-300">http://127.0.0.1:11434</code>.
                  </li>
                  <li>
                    <strong>Si usas red local (otro PC/móvil):</strong> define <code className="text-cyan-300">OLLAMA_HOST=0.0.0.0</code>, consulta tu IP con <code className="text-cyan-300">ipconfig</code> y usa <code className="text-cyan-300">http://TU_IP:11434</code>.
                  </li>
                  <li>
                    <strong>Si Urraka está desplegada en Render (internet):</strong> crea un túnel HTTPS gratuito con{' '}
                    <code className="text-cyan-300">cloudflared tunnel --url http://localhost:11434</code> y pega aquí la URL generada.
                  </li>
                </ol>
              )}

              {guideTab === 'lmstudio' && (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    Descarga LM Studio desde{' '}
                    <a href="https://lmstudio.ai" target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline inline-flex items-center gap-0.5">
                      lmstudio.ai <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    y busca un modelo (ej. <em>Qwen2.5-7B-Instruct GGUF</em>).
                  </li>
                  <li>Ve a la pestaña <strong>Developer (Local Server)</strong> en la barra izquierda de LM Studio.</li>
                  <li>Carga el modelo y activa <strong>Start Server</strong> (puerto por defecto <code className="text-cyan-300">1234</code>). Activa <em>Serve on Local Network</em> si conectas desde otro equipo.</li>
                  <li>Selecciona aquí <strong>IA Local → LM Studio</strong> y pega <code className="text-cyan-300">http://127.0.0.1:1234/v1</code> (o tu IP / túnel HTTPS).</li>
                  <li>Pulsa <strong>Probar conexión ahora</strong>: Nerdix detectará automáticamente el modelo cargado.</li>
                </ol>
              )}

              {guideTab === 'gemini' && (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    Entra en Google AI Studio:{' '}
                    <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline inline-flex items-center gap-0.5">
                      aistudio.google.com/apikey <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    con tu cuenta de Google.
                  </li>
                  <li>Pulsa <strong>Create API Key</strong> y copia la clave (empieza por <code className="text-cyan-300">AIza...</code>).</li>
                  <li>Selecciona aquí <strong>IA Online → Google Gemini</strong>, deja el modelo <code className="text-cyan-300">gemini-2.5-flash</code> y pega tu clave.</li>
                  <li>Tu clave se guarda cifrada con <strong>Fernet (AES+HMAC)</strong> en la base de datos y nunca se vuelve a mostrar completa.</li>
                </ol>
              )}

              {guideTab === 'openai' && (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
                  <li>
                    <strong>OpenAI:</strong> crea tu clave en{' '}
                    <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline inline-flex items-center gap-0.5">
                      platform.openai.com/api-keys <ExternalLink className="w-3 h-3" />
                    </a>{' '}
                    y elige <strong>IA Online → OpenAI</strong> (modelo <code className="text-cyan-300">gpt-4o-mini</code>).
                  </li>
                  <li>
                    <strong>Groq (opción gratuita muy rápida):</strong> entra en{' '}
                    <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline inline-flex items-center gap-0.5">
                      console.groq.com/keys <ExternalLink className="w-3 h-3" />
                    </a>
                    , selecciona <strong>Compatible OpenAI</strong>, pon endpoint <code className="text-cyan-300">https://api.groq.com/openai/v1</code> y modelo <code className="text-cyan-300">llama-3.3-70b-versatile</code>.
                  </li>
                  <li>Pulsa <strong>Probar conexión ahora</strong> y luego <strong>Guardar y conectar Nerdix</strong>.</li>
                </ol>
              )}

              {guideTab === 'train' && (
                <div className="space-y-3 text-slate-300 leading-relaxed">
                  <div className="p-3.5 rounded-xl bg-surface-1 border border-line-subtle space-y-1.5">
                    <div className="font-bold text-cyan-300 flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4" />
                      Opción A — Especializar IA en la Nube (sin GPU, en 2 minutos)
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px]">
                      <li>Urraka ya inyecta automáticamente el contexto normativo en cada consulta a Gemini/OpenAI/Groq (con <code>temperature = 0.2-0.3</code> para evitar alucinaciones).</li>
                      <li>Si además quieres un asistente externo afinado (Gemini Gem / OpenAI Assistant), sube los PDFs oficiales públicos: <strong>BOE RD 311/2022 (ENS)</strong>, <strong>Guías CCN-STIC 800</strong>, <strong>RGPD/LOPDGDD</strong> y <strong>Directiva NIS2</strong>.</li>
                      <li>Pega el <strong>System Prompt oficial de Nerdix</strong> (botón copiar abajo) para exigir rigor legal y 0 fugas de PII.</li>
                    </ol>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(NERDIX_SYSTEM_PROMPT);
                        setCopiedPrompt(true);
                        setTimeout(() => setCopiedPrompt(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 text-[11px] font-semibold"
                    >
                      {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedPrompt ? 'System Prompt copiado' : 'Copiar System Prompt de Nerdix'}
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-surface-1 border border-line-subtle space-y-1.5">
                    <div className="font-bold text-emerald-300">
                      Opción B — Especializar y Entrenar tu IA Local (Ollama + QLoRA)
                    </div>
                    <ol className="list-decimal list-inside space-y-1 text-[11px]">
                      <li>
                        <strong>Personalización rápida en Ollama (sin entrenar):</strong> cambia <code>FROM</code> en{' '}
                        <code className="text-cyan-300">ml-training/Modelfile.ollama</code> a <code>qwen2.5:7b</code> y ejecuta:{' '}
                        <code className="text-emerald-300">ollama create nerdix-auditor:7b -f ml-training/Modelfile.ollama</code>.
                      </li>
                      <li>
                        <strong>Entrenamiento Fine-Tuning real (QLoRA 4-bit con GPU 16-24 GB):</strong> genera el dataset limpio sin PII con{' '}
                        <code className="text-cyan-300">python ml-training/build_compliance_dataset.py</code> y entrena con{' '}
                        <code className="text-cyan-300">ml-training/qlora_config.yaml</code> (ver guía completa en <code>docs/AI_MODEL_TRAINING.md</code>).
                      </li>
                      <li>
                        Cuantiza el resultado a GGUF (<code>Q4_K_M</code>), cárgalo en Ollama/LM Studio y escribe <code>nerdix-auditor:7b</code> arriba en el campo <strong>Modelo local</strong>.
                      </li>
                    </ol>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            {[
              { id: 'local' as const, label: 'IA Local', sub: 'Ollama / LM Studio', icon: Laptop },
              { id: 'online' as const, label: 'IA Online', sub: 'Gemini / OpenAI / Cloud', icon: Cloud },
              { id: 'builtin' as const, label: 'Motor Integrado', sub: 'Sin API externa', icon: Cpu },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleModeChange(item.id)}
                className={`btn-tactile p-3.5 rounded-xl border text-left transition-colors ${
                  mode === item.id
                    ? 'bg-accent/10 border-accent/50 text-white'
                    : 'bg-canvas border-line-subtle text-slate-400 hover:border-line hover:bg-surface-2/60'
                }`}
              >
                <item.icon className={`w-5 h-5 mb-1.5 ${mode === item.id ? 'text-cyan-400' : 'text-slate-500'}`} />
                <div className="text-sm font-semibold">{item.label}</div>
                <div className="text-[11px] opacity-80">{item.sub}</div>
              </button>
            ))}
          </div>

          {/* Explicit Local AI Warning */}
          {mode === 'local' && (
            <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-500/25 border-l-2 border-l-amber-400 text-amber-200/90 text-xs space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Aviso importante sobre IA Local e IP dinámica
              </div>
              <p className="leading-relaxed">
                Al conectar una <strong>IA local</strong> (Ollama o LM Studio), el servicio de redacción y análisis IA
                <strong> solo funcionará mientras tu equipo/servidor local esté encendido y accesible</strong>.
                Para evitar perder la conexión por cambios de <strong>IP dinámica</strong>, Urraka te solicitará
                confirmar o actualizar esta dirección en cada inicio de sesión.
              </p>
              <p className="text-[11px] text-amber-300/80">
                Tip para despliegue en Render: expón tu Ollama/LM Studio con Cloudflare Tunnel, Tailscale Funnel o IP pública + HTTPS.
              </p>
            </div>
          )}

          {/* Local AI Form */}
          {mode === 'local' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Servidor local</label>
                <select
                  value={provider}
                  onChange={(e) => {
                    const p = e.target.value as AIProviderType;
                    setProvider(p);
                    if (p === 'ollama' && (!endpointUrl || endpointUrl.includes('1234'))) {
                      setEndpointUrl('http://127.0.0.1:11434');
                    } else if (p === 'lmstudio' && (!endpointUrl || endpointUrl.includes('11434'))) {
                      setEndpointUrl('http://127.0.0.1:1234/v1');
                    }
                  }}
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                >
                  <option value="ollama">Ollama (/api/generate)</option>
                  <option value="lmstudio">LM Studio / LocalAI (OpenAI v1)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Modelo local</label>
                <input
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="Ej. llama3.1, qwen2.5, mistral"
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  IP actual o URL de tu IA local (actualizable en cada login)
                </label>
                <input
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="Ej. http://192.168.1.50:11434 o https://mi-ollama.trycloudflare.com"
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Token / API Key opcional (si proteges tu túnel local con Bearer)
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={currentConfig?.has_api_key ? `Guardada (${currentConfig.api_key_hint}) — dejar vacío para mantener` : 'Opcional'}
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                />
              </div>
            </div>
          )}

          {/* Online AI Form */}
          {mode === 'online' && (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Proveedor Online</label>
                <select
                  value={provider}
                  onChange={(e) => {
                    const p = e.target.value as AIProviderType;
                    setProvider(p);
                    if (p === 'gemini') setModelName('gemini-2.5-flash');
                    if (p === 'openai') setModelName('gpt-4o-mini');
                    if (p === 'openai_compatible') setModelName('llama-3.3-70b-versatile');
                  }}
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="openai_compatible">Compatible OpenAI (Groq, OpenRouter, Mistral...)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Modelo</label>
                <input
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder="gemini-2.5-flash / gpt-4o-mini"
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                />
              </div>
              {provider === 'openai_compatible' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">Endpoint HTTPS base</label>
                  <input
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://api.groq.com/openai/v1"
                    className="field-input w-full px-3 py-2.5 rounded-xl text-sm font-mono"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  API Key (se cifra en reposo con Fernet AES+HMAC)
                </label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    currentConfig?.has_api_key
                      ? `Clave guardada cifrada (${currentConfig.api_key_hint}) — escribe para reemplazar`
                      : 'Introduce tu API Key'
                  }
                  className="field-input w-full px-3 py-2.5 rounded-xl text-sm"
                />
              </div>
              <label className="sm:col-span-2 flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={promptOnLogin}
                  onChange={(e) => setPromptOnLogin(e.target.checked)}
                  className="rounded border-line bg-canvas text-accent accent-cyan-400"
                />
                Preguntar/confirmar conexión de IA al iniciar sesión
              </label>
            </div>
          )}

          {mode === 'builtin' && (
            <div className="p-4 rounded-xl bg-canvas border border-line-subtle text-xs text-slate-300 leading-relaxed">
              El <strong className="text-white">Motor Integrado de Nerdix</strong> funciona siempre sin API keys ni servidor local:
              analiza evidencias, redacta hallazgos/recomendaciones para ENS/ISO 27001/RGPD/NIS2 y sintetiza volcados masivos de +55.000 páginas.
              En cualquier momento puedes cambiar a tu IA Local u Online desde la barra superior.
            </div>
          )}

          {/* Live test results */}
          {testResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-2 animate-reveal-fade ${
                testResult.reachable
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : 'bg-red-500/10 border-red-500/30 text-red-200'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {testResult.reachable ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                )}
                <span>
                  {testResult.message} ({testResult.latency_ms} ms)
                </span>
              </div>
              {testResult.detected_models.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {testResult.detected_models.slice(0, 8).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModelName(m)}
                      className="px-2 py-0.5 rounded bg-canvas border border-emerald-500/30 hover:border-accent text-[11px] font-mono btn-tactile"
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs animate-reveal-fade">{error}</div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-line-subtle bg-canvas/60">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="btn-secondary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium"
          >
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Probar conexión ahora
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-medium"
            >
              {isLoginPrompt ? 'Continuar sin cambios' : 'Cancelar'}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="btn-primary inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Guardar y conectar Nerdix
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
