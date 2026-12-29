<p align="center">
  <img src="branding/urraka-banner.svg" alt="Urraka · Plataforma SaaS IA de Cumplimiento Normativo con Nerdix" width="100%" />
</p>

<p align="center">
  <img src="branding/urraka-logo.svg" alt="Logo Urraka" width="96" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="branding/urraka-wordmark.svg" alt="Wordmark Urraka" height="72" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="branding/nerdix-avatar.svg" alt="Avatar Nerdix IA" width="96" />
</p>

# Urraka · Plataforma SaaS IA de Cumplimiento Normativo en Ciberseguridad

**Urraka** es una plataforma **SaaS Multi-Tenant** (Web + API + App Android en Flutter) diseñada para eliminar la fricción de la documentación normativa y auditorías de ciberseguridad (**ENS RD 311/2022**, **ISO/IEC 27001:2022**, **RGPD/LOPDGDD** y **Directiva NIS2**).

---

## Funcionalidades Principales

- **Arquitectura SaaS Multi-Tenant Zero-Leakage con RBAC y RGPD**:
  - Separación de **Plano de Control SaaS** (Render + Neon) y **Plano de Datos Soberano**: cada organización elige guardar sus archivos en **su propio PC/servidor (`local-agent/`)**, en el **navegador local (`browser_local`, 0 bytes subidos)**, en su **propio S3/MinIO (`byos_s3`)** o en **Cloud gestionado**.
  - Roles `owner`, `admin`, `dpo` (Delegado de Protección de Datos), `auditor` y `viewer`, más derechos **RGPD ARCO-POL** ejecutables (exportación Art. 15/20, rectificación Art. 16, derecho al olvido Art. 17 con anonimización de logs y retención configurable).
- **Pipeline de Entrenamiento de Modelo IA Especializado (`ml-training/`)**:
  - Guía completa (`docs/AI_MODEL_TRAINING.md`), generador de datasets SFT/DPO anonimizados (`build_compliance_dataset.py`), configuración QLoRA 4-bit (`qlora_config.yaml`) y `Modelfile.ollama` para empaquetar `nerdix-auditor:7b` y ejecutarlo 100% en local.
- **4 Normativas precargadas listas para auditar**:
  - **ENS (RD 311/2022)**, **ISO/IEC 27001:2022**, **RGPD / LOPDGDD** y **Directiva NIS2 (UE 2022/2555)** con guías de auditoría y evidencias esperadas.
- **Bóveda de Evidencias (Documentos e Imágenes) con Cadena de Custodia**:
  - Validación real de *magic bytes* + Pillow/OOXML (rechaza archivos falsificados o XSS), almacenamiento híbrido gratuito (**Neon PostgreSQL** por defecto para sobrevivir reinicios de Render, o **Cloudflare R2 / Supabase S3**), hash **SHA-256** automático y verificación de integridad en un clic.
- **Analizador IA de Documentos Masivos (+55.000 páginas en Streaming O(1) RAM)**:
  - Pensado para auditorías reales con archivos gigantes (ej. volcados forenses de iPhone de >55.000 páginas, escaneos Nessus/Qualys o logs SIEM de hasta 500 MB).
  - Lee página a página en memoria constante, **anonimiza PII y credenciales** automáticamente, extrae hallazgos críticos con número de página/línea exacto, mapea controles normativos y aplica conclusiones al informe con IA.
- **BYOAI — Conecta tu propia IA (Local u Online)**:
  - **IA Online**: Google Gemini, OpenAI o cualquier proveedor compatible HTTPS (API Key cifrada en BD con **Fernet AES+HMAC**).
  - **IA Local**: Ollama o LM Studio con protección **anti-SSRF**, aviso explícito de que requiere el servidor local activo y **diálogo automático en cada inicio de sesión** para verificar y actualizar la **IP dinámica**.
  - **Motor Normativo Integrado**: funciona siempre aunque no configures ninguna API externa.
- **Generación Automática de Informes Profesionales**:
  - Exportación en **PDF** (con imágenes de evidencias incrustadas y tablas por dominio), **Word (.docx)** editable y **Markdown (.md)**, incluyendo la sección de análisis IA de volcados masivos y firmas SHA-256.
- **App Móvil Android en Flutter (`mobile/`)**:
  - Captura directa con **cámara**, galería, selector de documentos y notas de campo sincronizadas con SHA-256 contra la misma API SaaS, incluyendo el aviso/verificación de IA local en el login.

---

## Estructura del Repositorio

```text
.
├── branding/                 # Kit de identidad visual SVG (Logo Urraka, Nerdix, Wordmark, Banner, Favicon)
├── backend/                  # Plano de Control SaaS (FastAPI + Neon + Argon2id + BYOAI + BYOS + RGPD)
├── local-agent/              # Agente Soberano Local (Bóveda privada + Escáner +55k págs en el PC/servidor)
├── ml-training/              # Generador datasets SFT/DPO anonimizados + QLoRA + Modelfile Ollama
├── frontend/                 # Aplicación Web React 18 + TypeScript + Vite + Tailwind CSS
├── mobile/                   # Aplicación Android Flutter (cámara, documentos, notas, Local Agent, BYOAI)
├── docs/
│   ├── SECURITY.md           # Controles OWASP, Argon2id, anti-IDOR, anti-SSRF, SHA-256
│   ├── DATA_PROTECTION_RGPD.md # Sistema de usuarios, RBAC, RAT y derechos ARCO-POL
│   ├── SOVEREIGN_STORAGE.md  # Modos Zero-Leakage (Local Agent, Navegador Local, BYOS S3)
│   ├── AI_MODEL_TRAINING.md  # Guía completa y datos para entrenar un modelo IA especializado
│   ├── DEPLOY_RENDER_NEON.md # Despliegue 100% gratuito en Render + Neon (+ R2/Supabase)
│   └── GIT_GITHUB_WORKFLOW.md# Guía de ramas, commits y PRs para equipos de 1 a 5 personas
├── Dockerfile                # Build multi-etapa (Frontend + Backend en 1 servicio)
├── render.yaml               # Blueprint de despliegue en Render
└── .github/workflows/ci.yml  # Integración continua (pytest + tsc + vite build)
```

---

## Arranque Rápido en Local

### 1. Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
- Documentación interactiva Swagger/OpenAPI: `http://127.0.0.1:8000/docs`
- Ejecutar pruebas automatizadas:
```powershell
pytest -v
```

### 2. Frontend (React + TypeScript)
```powershell
cd frontend
npm install
npm run dev
```
- Abre `http://localhost:5173` (el proxy de Vite redirige `/api` a `http://127.0.0.1:8000`).

### 3. App Android (Flutter)
```powershell
cd mobile
flutter pub get
flutter run
```
*(En emulador Android usa `http://10.0.2.2:8000`; en dispositivo físico usa la IP de tu PC o tu URL de Render).*

---

## Documentación Adicional
- [Manual de Identidad de Marca (Urraka & Nerdix)](docs/BRAND_GUIDELINES.md)
- [Seguridad y Cumplimiento OWASP](docs/SECURITY.md)
- [Sistema de Usuarios y Protección de Datos (RGPD/LOPDGDD)](docs/DATA_PROTECTION_RGPD.md)
- [Soberanía de Datos y Almacenamiento Local/BYOS](docs/SOVEREIGN_STORAGE.md)
- [Modelo Dual SaaS Demo + Servidor Propio con Control de Suscripción Ed25519](docs/SELF_HOSTED_LICENSING.md)
- [Proceso y Datos para Entrenar el Modelo IA Especializado](docs/AI_MODEL_TRAINING.md)
- [Despliegue Gratuito en Render + Neon](docs/DEPLOY_RENDER_NEON.md)
- [Flujo de Trabajo Git y GitHub en Equipo](docs/GIT_GITHUB_WORKFLOW.md)
