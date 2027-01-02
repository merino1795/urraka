"""AI Compliance Drafting Assistant supporting User BYOAI (Local Ollama/LM Studio & Online Gemini/OpenAI) + Builtin Engine."""

from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import HTTPException
import httpx

from app.config import get_settings
from app.crypto_utils import decrypt_secret, validate_ai_endpoint_url
from app.models import AuditControl, AuditProject, UserAIConfig
from app.routers.audits import compute_audit_stats

LOCAL_AI_WARNING = (
    "Aviso de IA Local: Al conectar una IA local (Ollama / LM Studio), el servicio de IA solo "
    "funcionará mientras tu equipo/servidor local esté encendido y accesible. Si usas IP dinámica, "
    "Urraka te solicitará verificar o actualizar la IP/URL en cada inicio de sesión."
)


def _strip_thinking_tags(text: str) -> str:
    """Remove <think>...</think> reasoning blocks emitted by Qwen3/DeepSeek local models."""
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL | re.IGNORECASE)
    return cleaned.strip()


def _normalize_openai_base(base_url: str, provider: str) -> str:
    clean = base_url.strip().rstrip("/")
    if not clean:
        return ""
    if provider == "lmstudio" and not clean.endswith(("/v1", "/models", "/chat/completions")):
        return f"{clean}/v1"
    return clean


def _extract_json_block(text: str) -> dict[str, Any] | None:
    text = _strip_thinking_tags(text)
    match = re.search(r"\{.*\}", text, re.DOTALL)
    if not match:
        return None
    try:
        return json.loads(match.group(0))
    except json.JSONDecodeError:
        return None


def _call_gemini(prompt: str, api_key: str, model: str) -> str | None:
    if not api_key:
        return None
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model or 'gemini-2.5-flash'}:generateContent?key={api_key}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.3, "maxOutputTokens": 1100},
    }
    try:
        with httpx.Client(timeout=25.0) as client:
            resp = client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
            return data["candidates"][0]["content"]["parts"][0]["text"]
    except Exception:
        return None


def _call_openai_compatible(
    prompt: str,
    *,
    base_url: str,
    api_key: str,
    model: str,
    provider: str = "openai_compatible",
    mode: str = "online",
    timeout: float = 25.0,
) -> str | None:
    try:
        validated_base = validate_ai_endpoint_url(base_url, mode)
    except HTTPException:
        return None
    if not validated_base:
        return None
    clean_base = _normalize_openai_base(validated_base, provider)
    url = clean_base if clean_base.endswith("/chat/completions") else f"{clean_base}/chat/completions"
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload: dict[str, Any] = {
        "model": model or "gpt-4o-mini",
        "temperature": 0.3,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Eres un auditor sénior de ciberseguridad experto en el Esquema Nacional de Seguridad (ENS, RD 311/2022), "
                    "ISO/IEC 27001:2022, RGPD/LOPDGDD y Directiva NIS2. "
                    "Responde siempre en español formal técnico y conciso."
                ),
            },
            {"role": "user", "content": prompt},
        ],
    }
    if provider == "lmstudio":
        # Disable runaway chain-of-thought loops on Qwen3/DeepSeek thinking models in LM Studio
        payload["reasoning_effort"] = "none"
    try:
        with httpx.Client(timeout=timeout, follow_redirects=False) as client:
            resp = client.post(url, headers=headers, json=payload)
            if resp.status_code in {400, 422} and "reasoning_effort" in payload:
                payload.pop("reasoning_effort", None)
                resp = client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            msg = resp.json()["choices"][0]["message"]
            content = msg.get("content") or ""
            return _strip_thinking_tags(content) if isinstance(content, str) and content.strip() else None
    except Exception:
        return None


def _call_ollama(prompt: str, *, base_url: str, model: str, api_key: str = "", mode: str = "local") -> str | None:
    if not base_url:
        return None
    try:
        clean_base = validate_ai_endpoint_url(base_url, mode).rstrip("/")
    except HTTPException:
        return None
    url = f"{clean_base}/api/generate"
    headers: dict[str, str] = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    payload = {
        "model": model or "llama3.1",
        "prompt": (
            "Eres un auditor sénior de ciberseguridad (ENS, ISO 27001, RGPD, NIS2). "
            "Responde en español técnico claro.\n\n" + prompt
        ),
        "stream": False,
    }
    try:
        with httpx.Client(timeout=45.0, follow_redirects=False) as client:
            resp = client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            return resp.json().get("response")
    except Exception:
        return None


def test_ai_connection(
    *,
    mode: str,
    provider: str,
    endpoint_url: str,
    model_name: str,
    api_key: str,
) -> dict[str, Any]:
    """Actively test live connectivity to the user's Local or Online AI provider."""
    t0 = time.perf_counter()

    if mode == "builtin" or provider == "builtin":
        return {
            "reachable": True,
            "provider": "builtin",
            "message": "Motor normativo integrado de Urraka activo (sin dependencias externas).",
            "detected_models": ["nerdix-compliance-engine"],
            "latency_ms": 1,
        }

    # SSRF protection: validate endpoint URL before making HTTP request
    if provider in {"ollama", "lmstudio", "openai_compatible"} and endpoint_url:
        try:
            validate_ai_endpoint_url(endpoint_url, mode)
        except HTTPException as exc:
            return {
                "reachable": False,
                "provider": provider,
                "message": f"URL de IA no válida: {exc.detail}",
                "detected_models": [],
                "latency_ms": 0,
            }

    try:
        with httpx.Client(timeout=8.0, follow_redirects=False) as client:
            if provider == "ollama":
                if not endpoint_url:
                    return {
                        "reachable": False,
                        "provider": "ollama",
                        "message": "Indica la IP/URL de tu servidor Ollama (ej. http://192.168.1.50:11434).",
                        "detected_models": [],
                        "latency_ms": 0,
                    }
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                resp = client.get(f"{endpoint_url.rstrip('/')}/api/tags", headers=headers)
                resp.raise_for_status()
                models = [m.get("name", "") for m in resp.json().get("models", []) if m.get("name")]
                ms = int((time.perf_counter() - t0) * 1000)
                return {
                    "reachable": True,
                    "provider": "ollama",
                    "message": f"Conectado a Ollama local ({len(models)} modelo(s) detectado(s)). Recuerda mantenerlo encendido.",
                    "detected_models": models[:20],
                    "latency_ms": ms,
                }

            if provider in {"lmstudio", "openai_compatible", "openai"}:
                base = (
                    "https://api.openai.com/v1"
                    if provider == "openai"
                    else _normalize_openai_base(endpoint_url, provider)
                )
                if not base:
                    return {
                        "reachable": False,
                        "provider": provider,
                        "message": "Debes indicar la URL base del servidor (ej. http://192.168.1.50:1234/v1).",
                        "detected_models": [],
                        "latency_ms": 0,
                    }
                if provider == "openai" and not api_key:
                    return {
                        "reachable": False,
                        "provider": "openai",
                        "message": "Introduce tu API Key de OpenAI para probar la conexión.",
                        "detected_models": [],
                        "latency_ms": 0,
                    }
                models_url = f"{base}/models" if not base.endswith("/models") else base
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                resp = client.get(models_url, headers=headers)
                resp.raise_for_status()
                data = resp.json()
                models = [m.get("id", "") for m in data.get("data", []) if m.get("id")]
                ms = int((time.perf_counter() - t0) * 1000)
                return {
                    "reachable": True,
                    "provider": provider,
                    "message": f"Conexión verificada correctamente con {provider} ({len(models)} modelo(s)).",
                    "detected_models": models[:20],
                    "latency_ms": ms,
                }

            if provider == "gemini":
                if not api_key:
                    return {
                        "reachable": False,
                        "provider": "gemini",
                        "message": "Introduce tu API Key de Google Gemini para probar la conexión.",
                        "detected_models": [],
                        "latency_ms": 0,
                    }
                resp = client.get(f"https://generativelanguage.googleapis.com/v1beta/models?key={api_key}")
                resp.raise_for_status()
                models = [
                    m.get("name", "").replace("models/", "")
                    for m in resp.json().get("models", [])
                    if "gemini" in m.get("name", "")
                ]
                ms = int((time.perf_counter() - t0) * 1000)
                return {
                    "reachable": True,
                    "provider": "gemini",
                    "message": f"Conexión con Google Gemini verificada ({len(models)} modelos disponibles).",
                    "detected_models": models[:15],
                    "latency_ms": ms,
                }

    except Exception as exc:
        ms = int((time.perf_counter() - t0) * 1000)
        extra = (
            " Verifica que tu IA local esté encendida y que la IP/túnel no haya cambiado."
            if mode == "local"
            else " Revisa tu API Key y la URL del proveedor."
        )
        return {
            "reachable": False,
            "provider": provider,
            "message": f"No se pudo conectar ({type(exc).__name__}).{extra}",
            "detected_models": [],
            "latency_ms": ms,
        }

    return {
        "reachable": False,
        "provider": provider,
        "message": "Proveedor no soportado.",
        "detected_models": [],
        "latency_ms": 0,
    }


def _call_llm_if_configured(
    prompt: str, user_ai_config: UserAIConfig | None = None
) -> tuple[str | None, str]:
    """Use the user's personal Local/Online AI first, then server env AI, else local builtin fallback."""
    if user_ai_config and user_ai_config.mode != "builtin" and user_ai_config.provider != "builtin":
        api_key = decrypt_secret(user_ai_config.api_key_encrypted)
        prov = user_ai_config.provider
        model = user_ai_config.model_name
        endpoint = user_ai_config.endpoint_url

        if prov == "gemini" and api_key:
            out = _call_gemini(prompt, api_key, model or "gemini-2.5-flash")
            if out:
                return out, f"user:gemini:{model or 'gemini-2.5-flash'}"
        elif prov == "openai" and api_key:
            out = _call_openai_compatible(
                prompt, base_url="https://api.openai.com/v1", api_key=api_key, model=model or "gpt-4o-mini"
            )
            if out:
                return out, f"user:openai:{model or 'gpt-4o-mini'}"
        elif prov in {"openai_compatible", "lmstudio"} and endpoint:
            out = _call_openai_compatible(
                prompt,
                base_url=endpoint,
                api_key=api_key,
                model=model or "local-model",
                provider=prov,
                mode=user_ai_config.mode,
                timeout=90.0 if prov == "lmstudio" else 45.0,
            )
            if out:
                return out, f"user:{prov}:{model or 'local-model'}"
        elif prov == "ollama" and endpoint:
            out = _call_ollama(
                prompt,
                base_url=endpoint,
                model=model or "llama3.1",
                api_key=api_key,
                mode=user_ai_config.mode,
            )
            if out:
                return out, f"user:ollama:{model or 'llama3.1'}"

        # If user configured local AI but it's currently offline, gracefully fall back with clear indicator
        return None, f"nerdix-compliance-engine (fallback: {prov} sin conexión)"

    # Server-level fallback configuration (optional env vars)
    settings = get_settings()
    if settings.ai_provider == "gemini" and settings.gemini_api_key:
        out = _call_gemini(prompt, settings.gemini_api_key, settings.gemini_model)
        if out:
            return out, f"gemini:{settings.gemini_model}"
    elif settings.ai_provider == "openai" and settings.openai_api_key:
        out = _call_openai_compatible(
            prompt,
            base_url="https://api.openai.com/v1",
            api_key=settings.openai_api_key,
            model=settings.openai_model,
        )
        if out:
            return out, f"openai:{settings.openai_model}"

    return None, "nerdix-compliance-engine"


def draft_control_assessment(
    audit: AuditProject,
    control: AuditControl,
    extra_context: str = "",
    user_ai_config: UserAIConfig | None = None,
) -> dict[str, Any]:
    """Generate structured findings, recommendations, suggested status and maturity."""
    evidence_lines = [
        f"- {ev.title or ev.original_filename} ({ev.file_kind}, origen={ev.source}, SHA256={ev.sha256_hash[:10]}...): {ev.notes or 'sin notas'}"
        for ev in control.evidences
    ]
    evidence_summary = "\n".join(evidence_lines) if evidence_lines else "Ninguna evidencia adjunta todavía."

    prompt = (
        f"Auditoría: {audit.name} | Organización: {audit.organization} | Normativa: {audit.framework.name}\n"
        f"Control {control.code} ({control.domain}) - {control.title}\n"
        f"Descripción: {control.description}\n"
        f"Guía de auditoría: {control.guidance}\n"
        f"Evidencias esperadas: {control.expected_evidence}\n"
        f"Estado actual: {control.status} | Madurez actual: {control.maturity_level}/5\n"
        f"Notas de campo: {control.field_notes or 'Sin notas'}\n"
        f"Contexto adicional: {extra_context or 'Ninguno'}\n"
        f"Evidencias cargadas:\n{evidence_summary}\n\n"
        "Devuelve SOLO un JSON válido con las claves: "
        '{"findings": "...", "recommendations": "...", '
        '"suggested_status": "compliant|partial|non_compliant|pending", "suggested_maturity": 0-5}'
    )

    llm_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    if llm_text:
        parsed = _extract_json_block(llm_text)
        if parsed and "findings" in parsed and "recommendations" in parsed:
            suggested_status = parsed.get("suggested_status", control.status)
            if suggested_status not in {"pending", "compliant", "partial", "non_compliant", "not_applicable"}:
                suggested_status = control.status
            suggested_maturity = max(0, min(5, int(parsed.get("suggested_maturity", control.maturity_level))))
            return {
                "provider_used": provider,
                "findings": str(parsed["findings"]).strip(),
                "recommendations": str(parsed["recommendations"]).strip(),
                "suggested_status": suggested_status,
                "suggested_maturity": suggested_maturity,
            }

    ev_count = len(control.evidences)
    notes_combined = " ".join(part for part in [control.field_notes.strip(), extra_context.strip()] if part)
    lower_notes = notes_combined.lower()

    negative_markers = ("falta", "no existe", "sin ", "ausencia", "obsolet", "incumpl", "pendiente", "abiert", "débil", "vulnerable")
    positive_markers = ("verificado", "implementado", "activo", "firmado", "cifrado", "mfa activo", "cumple", "correcto")
    has_neg = any(m in lower_notes for m in negative_markers)
    has_pos = any(m in lower_notes for m in positive_markers)

    if ev_count >= 2 and not has_neg:
        suggested_status, suggested_maturity = "compliant", 4
    elif ev_count >= 1 and has_pos and not has_neg:
        suggested_status, suggested_maturity = "compliant", 4
    elif ev_count >= 1 or (notes_combined and not has_neg):
        suggested_status, suggested_maturity = "partial", 2
    elif has_neg:
        suggested_status, suggested_maturity = "non_compliant", 1
    else:
        suggested_status = "pending" if control.status == "pending" else control.status
        suggested_maturity = max(control.maturity_level, 1 if ev_count else 0)

    ev_names = ", ".join(ev.original_filename for ev in control.evidences[:5])
    ev_sentence = (
        f"Se han recopilado y verificado {ev_count} evidencia(s) con integridad SHA-256 ({ev_names})."
        if ev_count > 0
        else f"No se han aportado evidencias que acrediten la implantación del control ({control.expected_evidence})."
    )
    notes_sentence = f" Observaciones de campo: «{notes_combined}»." if notes_combined else ""
    findings = (
        f"Evaluación del control {control.code} ({control.title}) en el dominio {control.domain} "
        f"para {audit.organization} bajo {audit.framework.code}. {ev_sentence}{notes_sentence}"
    )

    priority_label = {
        "critical": "Prioridad CRÍTICA (<= 30 días)",
        "high": "Prioridad ALTA (<= 60 días)",
        "medium": "Prioridad MEDIA (<= 90 días)",
        "low": "Prioridad BAJA (mejora continua)",
    }.get(control.criticality, "Prioridad MEDIA")

    if suggested_status == "compliant":
        recommendations = (
            f"Mantener la eficacia del control {control.code} mediante revisiones anuales, "
            f"conservando evidencias actualizadas ({control.expected_evidence})."
        )
    else:
        recommendations = (
            f"[{priority_label}] Implantar las medidas exigidas por {control.code}: "
            f"{control.guidance} Recopilar como mínimo: {control.expected_evidence}."
        )

    return {
        "provider_used": provider,
        "findings": findings,
        "recommendations": recommendations,
        "suggested_status": suggested_status,
        "suggested_maturity": suggested_maturity,
    }


def draft_executive_summary(
    audit: AuditProject, user_ai_config: UserAIConfig | None = None
) -> dict[str, str]:
    """Generate a formal executive summary for the full compliance audit report."""
    stats = compute_audit_stats(audit)
    critical_gaps = [
        f"{c.code} ({c.title})"
        for c in audit.controls
        if c.status in {"non_compliant", "partial"} and c.criticality in {"critical", "high"}
    ]

    prompt = (
        f"Redacta un resumen ejecutivo profesional en español (2-3 párrafos) para un informe de auditoría:\n"
        f"- Proyecto: {audit.name} | Organización: {audit.organization}\n"
        f"- Normativa: {audit.framework.name} ({audit.framework.version})\n"
        f"- Alcance: {audit.scope or 'Sistemas de información corporativos'}\n"
        f"- Cumplimiento global: {stats.compliance_rate}% | Madurez media: {stats.avg_maturity}/5\n"
        f"- Controles: {stats.total_controls} total | {stats.compliant} conformes | {stats.partial} parciales | "
        f"{stats.non_compliant} no conformes | {stats.pending} pendientes\n"
        f"- Evidencias SHA-256: {stats.evidence_count}\n"
        f"- Brechas prioritarias: {', '.join(critical_gaps[:6]) or 'Ninguna brecha crítica abierta'}\n"
    )

    llm_text, provider = _call_llm_if_configured(prompt, user_ai_config=user_ai_config)
    if llm_text:
        return {"provider_used": provider, "executive_summary": llm_text.strip()}

    if stats.compliance_rate >= 85:
        posture = "un nivel de cumplimiento ALTO y una postura de seguridad madura"
    elif stats.compliance_rate >= 60:
        posture = "un nivel de cumplimiento MODERADO con oportunidades claras de consolidación"
    else:
        posture = "un nivel de cumplimiento INICIAL/BAJO que requiere un plan de remediación prioritario"

    gaps_text = (
        f"Se han identificado desviaciones prioritarias en los controles {', '.join(critical_gaps[:6])}, "
        "que deben abordarse de manera inmediata para reducir el riesgo normativo y operativo."
        if critical_gaps
        else "No se han registrado no conformidades críticas abiertas hasta el momento."
    )

    summary = (
        f"La presente evaluación analiza la adecuación de {audit.organization} frente a "
        f"{audit.framework.name} ({audit.framework.version}) dentro del alcance definido "
        f"({audit.scope or 'entorno tecnológico corporativo'}). Sobre {stats.total_controls} controles, "
        f"se alcanza un índice de cumplimiento del {stats.compliance_rate}% y una madurez media de "
        f"{stats.avg_maturity}/5, reflejando {posture}.\n\n"
        f"Constan {stats.compliant} controles conformes, {stats.partial} parciales, {stats.non_compliant} "
        f"no conformes y {stats.pending} pendientes, respaldados por {stats.evidence_count} evidencia(s) "
        f"con cadena de custodia SHA-256.\n\n"
        f"{gaps_text} Se recomienda aprobar el plan de acción y verificar el cierre en 60-90 días."
    )
    return {"provider_used": provider, "executive_summary": summary}
