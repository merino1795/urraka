<p align="center">
  <img src="../branding/nerdix-avatar.svg" alt="Nerdix IA" width="110" />
  &nbsp;&nbsp;&nbsp;
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="72" />
</p>

# Entrenamiento de un Modelo de IA Especializado en Normativa de Ciberseguridad

Esta guía detalla el **proceso técnico completo y los datos necesarios** para entrenar y desplegar un modelo propio especializado (**`nerdix-auditor:7b`**) en auditoría normativa española/europea (**ENS RD 311/2022, ISO/IEC 27001:2022, RGPD/LOPDGDD, NIS2**) y triaje de volcados técnicos masivos (+55.000 páginas).

---

## 1. Estrategia Recomendada: Arquitectura Híbrida (RAG Normativo + QLoRA + DPO)

No se debe preentrenar un LLM desde cero (costaría millones de euros y alucinaría artículos legales cuando cambie la ley). La arquitectura óptima en ciberseguridad normativa combina tres capas:

1. **RAG Normativo (Retrieval-Augmented Generation)**:
   - Base vectorial (p. ej. Qdrant / pgvector en Neon) indexada con los textos oficiales exactos (BOE RD 311/2022, guías CCN-STIC, RGPD, NIS2).
   - Garantiza que cada cita legal y código de control (`op.acc.1`, `A.8.8`, `Art. 32 RGPD`, `Art. 21 NIS2`) sea **100% verificable y actualizable sin reentrenar el modelo**.
2. **Fine-Tuning Supervisado (SFT con QLoRA 4-bit)**:
   - Especializa un modelo base *open-weights* para dominar el **razonamiento de auditor**, el **estilo formal español**, la **salida JSON estricta** para integrarse con la API de Urraka y el **mapeo de evidencias técnicas (logs, volcados iPhone, Nessus) a controles normativos**.
3. **Alineación por Preferencias (DPO — Direct Preference Optimization)**:
   - Enseña al modelo a preferir respuestas rigurosas, trazables y sin datos personales frente a respuestas genéricas, inventadas o que repitan PII.

---

## 2. Datos Necesarios para el Entrenamiento (Fuentes 100% Legales y Sin PII Real)

> [!CAUTION]
> **Regla de Oro de Privacidad:** Nunca entrenes un modelo con documentos reales sin anonimizar de clientes (violaría el RGPD y el secreto profesional y provocaría memorización de datos confidenciales). Usa exclusivamente fuentes públicas oficiales y casos sintéticos/anonimizados.

### A. Corpus Normativo Público (para RAG y generación supervisada)
| Fuente Oficial | Contenido | Licencia / Acceso |
| --- | --- | --- |
| **BOE — RD 311/2022** | Texto consolidado del Esquema Nacional de Seguridad (ENS) | Público (BOE) |
| **CCN-CERT (Serie CCN-STIC 800)** | Guías 801 (Responsabilidades), 804 (Implantación), 808 (Verificación), 823 (Cloud), 881 | Público (CCN-CERT) |
| **EUR-Lex & BOE** | Reglamento (UE) 2016/679 (RGPD), LO 3/2018 (LOPDGDD), Directiva (UE) 2022/2555 (NIS2) | Público (UE/BOE) |
| **AEPD & ENISA** | Guías de Gestión de Brechas, EIPD/DPIA, Guías Técnicas de Implementación NIS2 | Público |
| **Frameworks Técnicos Abiertos** | NIST CSF 2.0, NIST SP 800-53, OWASP ASVS / MASVS (móvil), MITRE ATT&CK, NVD CVE | Dominio público / Apache 2.0 |

### B. Dataset de Instrucciones SFT (`train.jsonl` / `val.jsonl` — objetivo: 5.000 a 25.000 ejemplos)
Cada registro sigue formato **ChatML** (`system` / `user` / `assistant`) cubriendo 5 tareas clave:
1. **Evaluación de control**: `(código control + notas de campo + lista de evidencias SHA-256) -> JSON {findings, recommendations, suggested_status, suggested_maturity}`.
2. **Triaje de volcado masivo / forense móvil**: `(extracto anonimizado de volcado iPhone/Nessus/SIEM con página) -> controles impactados (ENS/ISO/RGPD/NIS2) + prioridad`.
3. **Redacción de Resumen Ejecutivo**: `(KPIs por dominio + brechas críticas) -> informe ejecutivo formal para Dirección/CISO`.
4. **Revisión de Evidencia Documental**: `(resumen de política/acta) -> qué requisitos cumple y qué le falta (ej. firma, fecha revisión, difusión)`.
5. **Rechazo de Alucinaciones y PII**: ejemplos donde faltan evidencias (el modelo debe marcar `pending` o `non_compliant` y **nunca inventar** que el cliente cumple).

### C. Dataset de Preferencias DPO (`dpo_pairs.jsonl` — objetivo: 1.500 a 5.000 pares)
- **`chosen`**: respuesta concisa, técnica, cita el control exacto, indica plazo de remediación según criticidad y mantiene `[EMAIL_REDACTED]` / `[DNI_NIE_REDACTED]`.
- **`rejected`**: respuesta vaga ("mejore su seguridad"), inventa artículos inexistentes o deduce cumplimiento sin evidencias.

---

## 3. Pipeline Técnico Paso a Paso

### Fase 1: Recolección, Limpieza y Anonimización (PII Scrubbing)
1. Normalización UTF-8 y extracción limpia de tablas/artículos.
2. **Deduplicación exacta y aproximada** (SHA-256 + MinHash LSH) para evitar sobreajuste.
3. **PII Scrubbing automático** (Microsoft Presidio + regex españoles de DNI/NIE, IBAN, teléfonos, correos, claves API).
4. División estratificada: **80% entrenamiento / 10% validación / 10% test ciego** (separado por normativa y dominio).

> En este repositorio se incluye el generador ejecutable [build_compliance_dataset.py](../ml-training/build_compliance_dataset.py) que construye automáticamente datasets SFT y DPO anonimizados a partir del catálogo de Urraka.

### Fase 2: Elección del Modelo Base (Open-Weights)
- **Recomendado Equilibrado (7B–8B)**: `Qwen/Qwen2.5-7B-Instruct` o `meta-llama/Llama-3.1-8B-Instruct` (excelente español técnico y JSON estructurado; corre en portátil/servidor con 8 GB VRAM en Q4).
- **Ligero para equipos modestos (3B)**: `Qwen/Qwen2.5-3B-Instruct` (corre en CPU o 4 GB VRAM).
- **Alta precisión servidor corporativo (12B–14B)**: `Qwen/Qwen2.5-14B-Instruct` o `mistralai/Mistral-Nemo-Instruct-2407`.

### Fase 3: Entrenamiento con QLoRA 4-bit (Económico y Reproducible)
Configuración de referencia incluida en [qlora_config.yaml](../ml-training/qlora_config.yaml):
- **Cuantización base**: `NF4` (4-bit `bitsandbytes`) + `bf16`.
- **Adaptadores LoRA**: `r=32`, `lora_alpha=64`, `lora_dropout=0.05`, aplicados sobre `q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj`.
- **Hiperparámetros**: `lr=2e-4` (cosine decay), `epochs=3`, `max_seq_len=4096`, `effective_batch_size=16`.
- **Hardware necesario**: 1 GPU de 16–24 GB VRAM (RTX 4090 / A10G / L4 en Google Colab Pro o RunPod; tiempo estimado para 10k ejemplos: **1,5 – 3 horas**, coste < 5 €).

### Fase 4: Evaluación Rigurosa antes de Producción
| Métrica | Umbral Objetivo | Cómo se mide |
| --- | :---: | --- |
| **Validez JSON estructurado** | ≥ 99% | Validación automática con Pydantic v2 |
| **Exactitud de mapeo de controles (F1)** | ≥ 0.88 | Benchmark ciego de 300 escenarios forenses/auditoría |
| **Tasa de alucinación normativa** | **0%** | Verificador de códigos/artículos existentes en catálogo oficial |
| **Fuga de PII (Privacy Leakage)** | **0%** | Suite adversarial con DNI/emails/tokens sintéticos |
| **Calidad de redacción auditora** | ≥ 4.3 / 5 | Revisión por auditores humanos + rúbrica LLM-as-a-Judge |

### Fase 5: Empaquetado Local Soberano (GGUF + Ollama)
1. Fusionar adaptadores LoRA con el modelo base (`merge_and_unload`).
2. Convertir y cuantizar a **GGUF `Q4_K_M`** (~4.7 GB para 7B) con `llama.cpp`.
3. Construir el modelo local en Ollama con el archivo incluido [Modelfile.ollama](../ml-training/Modelfile.ollama):
   ```bash
   ollama create nerdix-auditor:7b -f ml-training/Modelfile.ollama
   ```
4. Conectar `nerdix-auditor:7b` directamente desde el modal **"Conectar tu IA Local"** de Urraka: **especialización máxima + privacidad 100% local sin enviar datos a terceros**.
