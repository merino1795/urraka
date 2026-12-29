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

# Urraka · Plataforma SaaS / Self-Hosted de Ciberseguridad y Cumplimiento asistida por Nerdix

**Urraka** es una plataforma integral de ciberseguridad defensiva y cumplimiento normativo (**Web React + API FastAPI + Agente Local Soberano + App Android Flutter**) pensada tanto para empresas principiantes (**Ayuda Guiada paso a paso**) como para equipos técnicos y auditores (**ENS RD 311/2022**, **ISO/IEC 27001:2022**, **RGPD/LOPDGDD** y **Directiva NIS2**).

---

## Funcionalidades Principales

### 1. Auditoría Multi-Normativa, Test Rápido y Ayuda Guiada
- **4 normativas precargadas y combinables** en una misma auditoría: **ENS (RD 311/2022)**, **ISO/IEC 27001:2022**, **RGPD / LOPDGDD** y **Directiva NIS2 (UE 2022/2555)**.
- **Test Rápido Guiado en Modal**: preguntas claras con botones intuitivos (`Sí, lo tenemos` / `A medias` / `No lo tenemos` / `No nos aplica`) que al guardarse se cierra y muestra al instante el **Diagnóstico de Incumplimientos por Normativa** (qué normas fallan y por qué).
- **Ayuda Guiada (Modo Principiante)**: panel de 6 pasos con seguimiento automático en tiempo real y consejos en español sencillo dentro de cada tarea y pregunta.

### 2. Bóveda de Pruebas con Cadena de Custodia SHA-256 e Informes Automáticos
- Validación real de *magic bytes* + Pillow/OOXML (rechaza archivos falsificados o XSS), vista previa de imágenes y verificación de integridad **SHA-256** en 1 clic.
- **Exportación automática de informes** en **PDF** (con imágenes de evidencias incrustadas y tablas por dominio), **Word (`.docx`)** editable y **Markdown (`.md`)** con resumen ejecutivo de **Nerdix**.

### 3. Lector Inteligente de Archivos Gigantes (+55.000 páginas / Multi-GB)
- Pensado para auditorías reales con volcados forenses enormes (ej. auditorías de iPhone de >55.000 páginas y varios GB):
  - **Modo Automático (≤ 150 MB)**: análisis completo PDF/DOCX/TXT con citas exactas de página y línea.
  - **Streaming Local en Navegador (Multi-GB, 0 bytes subidos)**: lectura en bloques constantes de 4 MB (`File.slice()`), censura automática de PII/credenciales (`[EMAIL_REDACTED]`, `[DNI_NIE_REDACTED]`, `[SECRET_REDACTED]`) y envío solo del resumen compacto.
  - **Agente Local en Disco (`local-agent/`)**: lectura directa de PDFs comprimidos de hasta 20 GB / ilimitado en O(1) RAM sin subir el archivo a la nube.

### 4. Herramientas Defensivas de Ciberseguridad Integrales
- **Asistente OSINT Pasivo de Dominios**: recopila y organiza información 100% pública sobre cualquier dominio (DNS vía DoH, SPF/DMARC/MX/CAA, registro RDAP, certificado HTTPS/TLS, cabeceras de seguridad HTTP, `security.txt` y subdominios públicos en Transparencia de Certificados `crt.sh`) con **protección anti-SSRF**, nota 0–100, resumen sencillo de Nerdix y exportación de **Dossier OSINT (`.md`)**.
- **Auditoría Automática de Configuraciones de Servidor (Sin Subir Contraseñas)**:
  - **Agente Local (`POST /defensive/scan-configs`)** y **Scripts Ligeros de 1 Comando (Linux `.sh` y Windows `.ps1`)** de solo lectura que inspeccionan `sshd_config`, `nginx.conf`, `apache2.conf`, `Dockerfile`, `docker-compose.yml`, Kubernetes, PostgreSQL/MySQL/Redis y `.env`, **censuran todas las contraseñas en origen antes de salir del servidor** y generan una guía de endurecimiento lista para copiar.
- **Gestor de Vulnerabilidades**: registra, clasifica y **prioriza automáticamente** (`P1 - Urgente` a `P4 - Baja`, puntuación 0–100 y SLA) las vulnerabilidades detectadas, vincula controles normativos, propone **medidas correctivas paso a paso con Nerdix** y exporta el **Plan de Remediación (`.md`)**.
- **Escudo de Correo Anti-Phishing y Auditoría Técnica de Red**: análisis de archivos `.eml`, texto manual y escaneo efímero **IMAP/TLS de solo lectura** (SPF/DKIM/DMARC, suplantación de marca, acortadores, adjuntos de riesgo), además de análisis defensivo de inventarios `nmap -sV` con **comandos no destructivos de comprobación de parcheo**.

### 5. Arquitectura SaaS Multi-Tenant, Privacidad Zero-Leakage, Pagos y SuperAdmin
- **Separación estricta Cliente vs Operador SuperAdmin (Zero-Access Privacy Wall)**:
  - Los clientes operan aislados en su organización con RBAC (`Responsable`, `Admin Empresa`, `DPO`, `Auditor`, `Solo Lectura`).
  - La consola **Panel Operador Urraka (`PLATFORM_ADMIN_EMAILS`)** permite supervisar suscripciones, MRR estimado, uso numérico de recursos y licencias Self-Hosted **sin poder ver nunca auditorías, evidencias ni datos personales de ningún cliente**.
- **Pasarela de Pago (Stripe Checkout + Modo Sandbox)**: catálogo de planes (`Free`, `Pro 49 €/mes`, `Enterprise / Self-Hosted 199 €/mes`), sesiones de **Stripe Checkout** (PCI-DSS delegado), webhook firmado `HMAC-SHA256`, historial de facturas y modo Sandbox sin cargo real para demos.
- **Modelo Dual SaaS Demo + Self-Hosted con Licencias Ed25519**: despliegue en servidor propio del cliente controlado criptográficamente con licencias firmadas `URK1` (Ed25519), *heartbeat* periódico, periodo de gracia offline y revocación remota.
- **Soberanía de Datos y RGPD/LOPDGDD**: 4 modos de almacenamiento (`local_agent`, `browser_local` 0-bytes, `byos_s3` y `saas_cloud`), verificación de email al registrarse, **2FA/MFA TOTP con código QR y códigos de recuperación**, centro de **Ayuda y Soporte**, consentimientos verificables (Art. 7), exportación JSON (Art. 15/20) y **Derecho al Olvido (Art. 17)**.

### 6. Asistente IA **Nerdix** (Híbrido: Motor Integrado + BYOAI Local/Nube + Kit QLoRA)
- **Motor Experto Integrado**: funciona al instante sin coste ni API Keys.
- **BYOAI (Local u Online)**: conecta **Google Gemini**, **OpenAI** o IA local (**Ollama / LM Studio**) con API Keys cifradas (**Fernet AES+HMAC**), guía interactiva paso a paso de 5 pestañas y **verificación automática de IP dinámica al iniciar sesión**.
- **Kit de Entrenamiento Propio (`ml-training/`)**: generador de dataset SFT/DPO anonimizado (`build_compliance_dataset.py`), configuración QLoRA 4-bit (`qlora_config.yaml`) y `Modelfile.ollama` listos para entrenar `nerdix-auditor:7b`.

---

## Estructura del Repositorio

```text
.
├── branding/                 # Kit de identidad visual SVG (Urraka, Nerdix, Wordmark, Banner, Favicon)
├── backend/                  # API FastAPI (Multi-Tenant, OSINT, Config Auditor, Vulns, Billing, 2FA, RGPD)
├── local-agent/              # Agente Soberano Local (Bóveda privada + Escáner multi-GB + Escáner de configs)
├── ml-training/              # Generador datasets SFT/DPO anonimizados + QLoRA + Modelfile Ollama
├── frontend/                 # Aplicación Web React 18 + TypeScript + Vite + Tailwind CSS
├── mobile/                   # Aplicación Android Flutter (cámara, documentos, notas, Local Agent, BYOAI)
├── deploy/self-hosted/       # Docker Compose para clientes Self-Hosted con licencia Ed25519
├── docs/
│   ├── BRAND_GUIDELINES.md   # Manual de identidad visual de Urraka y Nerdix
│   ├── SECURITY.md           # Controles OWASP, Argon2id, anti-IDOR, anti-SSRF, SHA-256
│   ├── DATA_PROTECTION_RGPD.md # Sistema de usuarios, RBAC, RAT y derechos ARCO-POL
│   ├── SOVEREIGN_STORAGE.md  # Modos Zero-Leakage (Local Agent, Navegador Local, BYOS S3)
│   ├── SELF_HOSTED_LICENSING.md # Licencias Ed25519 y control de suscripción en servidor propio
│   ├── AI_MODEL_TRAINING.md  # Guía completa y datos para entrenar nerdix-auditor:7b
│   ├── DEPLOY_RENDER_NEON.md # Despliegue gratuito en Render + Neon (+ Stripe / R2 opcional)
│   └── GIT_GITHUB_WORKFLOW.md# Guía de ramas, commits y PRs para equipos de 1 a 5 personas
├── Dockerfile                # Build multi-etapa (Frontend + Backend en 1 único servicio)
├── render.yaml               # Blueprint de despliegue 1-clic en Render
└── .github/workflows/ci.yml  # Integración continua (26 tests backend + local-agent + tsc + vite build)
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
- Suite completa de pruebas automatizadas (**26 tests**):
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

### 3. Agente Local Soberano (Opcional — para bóveda en tu PC, PDFs multi-GB y escaneo automático de configs)
```powershell
cd local-agent
pip install -r requirements.txt
uvicorn agent:app --host 127.0.0.1 --port 8787
```

### 4. App Android (Flutter)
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
