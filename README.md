<p align="center">
  <img src="branding/urraka-banner.svg" alt="Urraka · Plataforma SaaS IA de Cumplimiento Normativo con Nerdix" width="100%" />
</p>

<p align="center">
  <img src="branding/urraka-shield.svg" alt="Escudo Urraka" width="84" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="branding/urraka-wordmark.svg" alt="Wordmark Urraka" height="72" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="branding/nerdix-avatar.svg" alt="Avatar Nerdix IA" width="92" />
</p>

# Urraka · Plataforma SaaS / Self-Hosted de Ciberseguridad y Cumplimiento asistida por Nerdix

<p align="center">
  <a href="https://urraka-saas-zxqi.onrender.com" target="_blank">
    <img src="https://img.shields.io/badge/Demo%20en%20vivo%20(Render)-urraka--saas--zxqi.onrender.com-22D3EE?style=for-the-badge&logo=render&logoColor=080B10" alt="Abrir Demo en Render" />
  </a>
  &nbsp;
  <a href="https://urraka-saas-zxqi.onrender.com/docs" target="_blank">
    <img src="https://img.shields.io/badge/API%20Swagger%20Docs-%2Fdocs-0F172A?style=for-the-badge&logo=fastapi&logoColor=22D3EE" alt="API Swagger Docs" />
  </a>
</p>

> **Probar online ahora:** accede directamente a la versión desplegada en Render en **[https://urraka-saas-zxqi.onrender.com](https://urraka-saas-zxqi.onrender.com)** *(al estar en plan gratuito de Render, el primer arranque en frío puede tardar ~25–30 segundos en despertar)*.

**Urraka** es una plataforma integral de ciberseguridad defensiva y cumplimiento normativo (**Web React + API FastAPI + Agente Local Soberano + App Android Flutter**) diseñada con una interfaz profesional *Obsidian Glass* y pensada tanto para empresas que empiezan (**Test Rápido en lenguaje sencillo y Ayuda Guiada paso a paso**) como para equipos técnicos y auditores (**ENS RD 311/2022**, **ISO/IEC 27001:2022**, **RGPD/LOPDGDD** y **Directiva NIS2**).

---

## Funcionalidades Principales

### 1. Auditoría Multi-Normativa, Test Rápido Sencillo y Ayuda Guiada
- **4 normativas precargadas y combinables** en un único proyecto: **ENS (RD 311/2022)**, **ISO/IEC 27001:2022**, **RGPD / LOPDGDD** y **Directiva NIS2 (UE 2022/2555)** (36 controles base).
- **Test Rápido en Lenguaje Cotidiano (75 preguntas claras)**: cada requisito técnico normativo se desglosa en 2–3 preguntas muy sencillas del día a día con ejemplos prácticos y botones intuitivos (`Sí` / `A medias` / `No` / `No aplica`), filtro por normativa o pendientes y botón opcional *«Nota / norma»*. Al pulsar **«Guardar y ver resultado»**, Urraka agrega automáticamente las respuestas a cada control y despliega el **Diagnóstico de Brechas por Normativa**.
- **Ayuda Guiada (Modo Principiante)**: panel de 6 pasos con seguimiento automático en tiempo real y explicaciones sin tecnicismos.

### 2. Bóveda de Pruebas SHA-256 y Estudio de Informes Personalizados
- Validación estricta de *magic bytes* + Pillow/OOXML (rechaza archivos falsificados o XSS), vista previa de imágenes y verificación de integridad **SHA-256** en 1 clic.
- **Estudio de Personalización de Informes con Vista Previa en Vivo (`Informes Finales`)**:
  - **Formatos:** **PDF** maquetado, **Word editable (`.docx`)** y **Markdown (`.md`)**.
  - **Logo de tu empresa:** subida de PNG (con transparencia preservada), JPG o WebP (sin metadatos EXIF), guardado para toda la organización e incrustado en la portada de PDF y Word.
  - **Plantillas, papel y colores:** 3 diseños (*Ejecutivo Moderno*, *Corporativo Clásico* y *Técnico Compacto*), tamaño **A4 / Carta US**, orientación **Vertical / Horizontal** y paletas personalizables de color principal y de acento.
  - **Marca de agua, confidencialidad y marca blanca:** marca diagonal real en todas las páginas (canvas transparente en PDF y objeto VML nativo en Word) con presets y opacidad ajustable, encabezados/pies propios, selección granular de secciones y opción **marca blanca** (ocultar sello Urraka).

### 3. Lector Inteligente de Archivos Gigantes (+55.000 páginas / Multi-GB)
- Pensado para auditorías reales con volcados forenses enormes (ej. auditorías de iPhone de >55.000 páginas y varios GB):
  - **Modo Automático (≤ 150 MB)**: análisis completo PDF/DOCX/TXT con citas exactas de página y línea.
  - **Streaming Local en Navegador (Multi-GB, 0 bytes subidos)**: lectura en bloques constantes de 4 MB (`File.slice()`), censura automática de PII/credenciales (`[EMAIL_REDACTED]`, `[DNI_NIE_REDACTED]`, `[SECRET_REDACTED]`) y envío solo del resumen compacto.
  - **Agente Local en Disco (`local-agent/`)**: lectura directa de PDFs comprimidos de hasta 20 GB / ilimitado en O(1) RAM sin subir el archivo a la nube.

### 4. Herramientas Defensivas de Ciberseguridad Integrales
- **Asistente OSINT Pasivo de Dominios**: DNS vía DoH, SPF/DMARC/MX/CAA, registro RDAP, certificado HTTPS/TLS, cabeceras de seguridad HTTP, `security.txt` y subdominios en `crt.sh` con **protección anti-SSRF**, nota 0–100, resumen sencillo de Nerdix y exportación de **Dossier OSINT (`.md`)**.
- **Auditoría Automática de Configuraciones de Servidor (Sin Subir Contraseñas)**:
  - **Agente Local (`POST /defensive/scan-configs`)** y **Colectores Ligeros sin fricción** (script Linux `.sh` y archivo Windows `.bat` de doble clic sin permisos de administrador) de solo lectura para `sshd_config`, `nginx.conf`, `apache2.conf`, `Dockerfile`, `docker-compose.yml`, Kubernetes, PostgreSQL/MySQL/Redis y `.env`, **censurando todas las contraseñas en origen** antes de salir del servidor.
- **Gestor de Vulnerabilidades**: registra, clasifica y **prioriza automáticamente** (`P1 - Urgente` a `P4 - Baja`, puntuación 0–100 y SLA), vincula controles normativos, propone **planes de remediación con Nerdix** y exporta el **Plan de Remediación (`.md`)**.
- **Escudo de Correo Anti-Phishing y Auditoría Técnica de Red**: análisis de `.eml`, texto manual y escaneo efímero **IMAP/TLS de solo lectura** (SPF/DKIM/DMARC, suplantación de marca, adjuntos de riesgo), además de análisis defensivo de `nmap -sV` con **comandos no destructivos de verificación de parches**.

### 5. Gestión de Perfil, Recuperación Segura, Soporte Corporativo y SuperAdmin Zero-Access
- **Experiencia de Interfaz Profesional (*Obsidian Glass*)**: paneles traslúcidos con fondo dinámico reactivo al puntero/scroll, transiciones direccionales encadenadas, barra lateral colapsable y paleta de comandos rápida (`Ctrl+K`).
- **Perfil de Usuario, Recortador de Avatar, Gestión de Equipo y Baja Segura**:
  - Todos los usuarios pueden editar su nombre, cambiar su contraseña (mínimo 12 caracteres + entropía de Shannon), subir su foto de perfil con un **recortador interactivo de encuadre y zoom** (`128×128` WebP sin EXIF) y **eliminar su cuenta** de forma segura (con confirmación de contraseña + texto `ELIMINAR` y anonimización RGPD).
  - Los responsables/administradores de empresa pueden renombrar su organización, editar nombre/rol/estado, restablecer contraseñas y **eliminar miembros** del equipo.
  - Sesiones endurecidas en web: `access_token` solo en memoria, `refresh_token` en cookie **`HttpOnly; SameSite=Strict`** con rotación automática, revocación de sesión en `/logout` e invalidación tras cambio de contraseña.
- **Recuperación de Contraseña Protegida + Correos Corporativos HTML**:
  - Flujo *«¿Has olvidado tu contraseña?»* con enlace de un solo uso hasheado (SHA-256), caducidad configurable (`PASSWORD_RESET_TOKEN_MINUTES`, 30 min por defecto), límite de frecuencia (`PASSWORD_RESET_COOLDOWN_HOURS`, 24 h por defecto o 168 h semanal) y **exigencia obligatoria de código 2FA/recuperación** si el usuario tiene doble factor activo.
  - Todos los correos del sistema (verificación, recuperación y soporte) comparten una **plantilla HTML corporativa** con escudo de Urraka, encabezado, bloques destacados y pie legal RGPD.
- **Consola SuperAdmin Zero-Access y Bandeja de Tickets en la App**:
  - Aislamiento estricto: el Operador (`PLATFORM_ADMIN_EMAILS`) supervisa suscripciones, MRR estimado, uso numérico de recursos, licencias Self-Hosted y baja de organizaciones **sin acceso a auditorías ni evidencias de clientes**.
  - **Bandeja de Tickets de Soporte integrada**: el perfil Admin puede filtrar tickets (*Abiertos / En curso / Resueltos*) y **responder directamente desde la app**, enviando automáticamente el correo corporativo HTML de Urraka al cliente y dejando el hilo visible en *Ayuda y Soporte*.
- **Pasarela de Pago (Stripe Checkout + Sandbox), Licencias Ed25519 y RGPD**:
  - Planes (`Free`, `Pro 49 €/mes`, `Enterprise / Self-Hosted 199 €/mes`), licencias firmadas `URK1` (Ed25519), 4 modos de soberanía de datos (`local_agent`, `browser_local`, `byos_s3`, `saas_cloud`), 2FA/TOTP con QR y derechos ARCO-POL completos (Art. 7, 15, 16, 17 y 20 RGPD).

### 6. Asistente IA **Nerdix** (Híbrido: Motor Integrado + BYOAI Local/Nube + Kit QLoRA)
- **Motor Experto Integrado**: operativo al instante sin coste ni API Keys.
- **BYOAI (Local u Online)**: conecta **Google Gemini**, **OpenAI** o IA local (**Ollama / LM Studio**, con normalización automática de `/v1` y `reasoning_effort=none` para modelos Qwen3) con API Keys cifradas (**Fernet HKDF-SHA256**), validación anti-SSRF con comprobación DNS + `follow_redirects=False` y verificación inteligente al iniciar sesión cuando no está configurada o se usa túnel remoto.
- **Kit de Entrenamiento Propio (`ml-training/`)**: generador de dataset SFT/DPO anonimizado (`build_compliance_dataset.py`), configuración QLoRA 4-bit (`qlora_config.yaml`) y `Modelfile.ollama` para `nerdix-auditor:7b`.

### 7. App Android Complementaria en Flutter (`Urraka Field`)
- Diseñada con estética **Obsidian Glass** y el escudo oficial para auditar en campo y dejar todos los datos listos para emitir los informes en **Urraka Web**:
  - **Acceso seguro**: 2FA/TOTP y códigos de recuperación, renovación automática de sesión (`refresh_token`), recuperación de contraseña por correo y servidor configurable (apuntando por defecto a `https://urraka-saas-zxqi.onrender.com`).
  - **Captura de evidencias SHA-256**: fotos de cámara, galería y documentos con verificación de integridad en 1 toque y soporte Zero-Leakage para Agente Local.
  - **Test Rápido Sencillo en Campo**: las mismas **75 preguntas claras** con guardado local, filtro de pendientes y diagnóstico de brechas por normativa.
  - **Mi Perfil y Soporte**: editar nombre, foto de perfil, contraseña, Nerdix IA y tickets de soporte con respuestas del Admin.

---

## Estructura del Repositorio

```text
.
├── branding/                     # Kit de identidad visual SVG (urraka-shield, logo, wordmark, nerdix, banner)
├── backend/                      # API FastAPI (Multi-Tenant, Reports Branding, Support Admin, Auth/Reset/2FA, OSINT, Vulns)
├── local-agent/                  # Agente Soberano Local (Bóveda privada + Escáner multi-GB + Escáner de configs)
├── ml-training/                  # Generador datasets SFT/DPO anonimizados + QLoRA + Modelfile Ollama
├── frontend/
│   ├── public/brand/             # Activos públicos (urraka-shield.svg, favicon, etc.)
│   └── src/
│       ├── components/           # Vistas principales (ReportsTab, QuestionnaireTab, PlatformAdminTab, etc.)
│       ├── components/ui/        # Sistema visual (DynamicBackdrop, ComplianceRing, CommandPalette, AvatarCropModal)
│       └── data/                 # Banco de 75 preguntas sencillas en español (simpleQuestions.ts)
├── mobile/                       # Aplicación Android Flutter (cámara, documentos, notas, Local Agent, BYOAI)
├── deploy/self-hosted/           # Docker Compose para clientes Self-Hosted con licencia Ed25519
├── docs/
│   ├── BRAND_GUIDELINES.md       # Manual de identidad visual, sistema Obsidian Glass y correos/informes
│   ├── SECURITY.md               # Controles OWASP, Argon2id, 2FA, recuperación segura, anti-IDOR/SSRF, SHA-256
│   ├── DATA_PROTECTION_RGPD.md   # Usuarios, perfiles, RBAC, RAT y derechos ARCO-POL
│   ├── SOVEREIGN_STORAGE.md      # Modos Zero-Leakage (Local Agent, Navegador Local, BYOS S3)
│   ├── SELF_HOSTED_LICENSING.md  # Licencias Ed25519 y control de suscripción en servidor propio
│   ├── AI_MODEL_TRAINING.md      # Guía completa y datos para entrenar nerdix-auditor:7b
│   ├── DEPLOY_RENDER_NEON.md     # Despliegue gratuito en Render + Neon (+ SMTP, Stripe y R2 opcionales)
│   └── GIT_GITHUB_WORKFLOW.md    # Guía de ramas, commits y PRs en equipo
├── Dockerfile                    # Build multi-etapa (Frontend + Backend en 1 único servicio)
├── render.yaml                   # Blueprint de despliegue 1-clic en Render
└── .github/workflows/ci.yml      # Integración continua (tests backend + local-agent + tsc + vite build)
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
- Suite de pruebas automatizadas:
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

### 3. Agente Local Soberano (Opcional — bóveda en tu PC, PDFs multi-GB y escaneo de configs)
```powershell
cd local-agent
pip install -r requirements.txt
uvicorn agent:app --host 127.0.0.1 --port 8787
```

### 4. App Android (`Urraka Field` · Flutter)
```powershell
cd mobile
flutter pub get
flutter test
flutter run
# Generar APK release listo para instalar en Android:
flutter build apk --release
```
*(Configurada por defecto contra `https://urraka-saas-zxqi.onrender.com`; editable desde el botón «Servidor» del login para usar `http://10.0.2.2:8000` en emulador o la IP local de tu PC).*

---

## Documentación Adicional
- [Manual de Identidad de Marca (Urraka & Nerdix)](docs/BRAND_GUIDELINES.md)
- [Seguridad y Cumplimiento OWASP](docs/SECURITY.md)
- [Informe Maestro de Auditoría y Remediación de Seguridad](SECURITY_AUDIT_REPORT.md)
- [Sistema de Usuarios y Protección de Datos (RGPD/LOPDGDD)](docs/DATA_PROTECTION_RGPD.md)
- [Soberanía de Datos y Almacenamiento Local/BYOS](docs/SOVEREIGN_STORAGE.md)
- [Modelo Dual SaaS Demo + Servidor Propio con Control de Suscripción Ed25519](docs/SELF_HOSTED_LICENSING.md)
- [Proceso y Datos para Entrenar el Modelo IA Especializado](docs/AI_MODEL_TRAINING.md)
- [Despliegue Gratuito en Render + Neon](docs/DEPLOY_RENDER_NEON.md)
- [Flujo de Trabajo Git y GitHub en Equipo](docs/GIT_GITHUB_WORKFLOW.md)
