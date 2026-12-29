<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Arquitectura de Seguridad — Urraka

Urraka está diseñado bajo principios de **Seguridad por Diseño (Security by Design)** y alineado con **OWASP Top 10** y **OWASP ASVS**.

## 1. Autenticación y Gestión de Contraseñas
- **Hashing Argon2id** (`argon2-cffi`, parámetros OWASP: `time_cost=3`, `memory_cost=65536`, `parallelism=2`).
- **Política de contraseñas robustas**: mínimo 10 caracteres combinando mayúsculas, minúsculas, dígitos y símbolo especial.
- **JWT Access + Refresh Tokens** con caducidad corta (30 min access / 7 días refresh) y `SECRET_KEY` obligatoria de ≥32 caracteres en producción (`APP_ENV=production`).
- **Protección contra fuerza bruta**: rate limiter por ventana deslizante (`IP + email`) que bloquea con HTTP `429 Too Many Requests`.

## 2. Arquitectura SaaS Multi-Tenant y RBAC (Anti-IDOR / Anti-BOLA)
- Cada organización dispone de un **`tenant_id`** único y aislado.
- Todas las consultas y operaciones sobre auditorías, controles, evidencias, análisis masivos y logs validan estrictamente `resource.tenant_id == current_user.tenant_id`.
- **RBAC por organización**:
  - `owner` / `admin`: gestión de plan SaaS, alta/gestión de miembros, auditorías y logs.
  - `auditor`: creación/edición de auditorías, controles, evidencias, análisis IA e informes.
  - `viewer`: acceso exclusivamente de lectura y descarga de informes.

## 3. Seguridad de Archivos y Cadena de Custodia
- **Lista blanca estricta** de extensiones permitidas (imágenes raster y documentos ofimáticos/texto).
- **Validación de *Magic Bytes* y estructura interna**:
  - PDF verificado por cabecera `%PDF-`.
  - Imágenes verificadas por firma binaria + decodificación completa con `Pillow` (rechaza archivos polyglot o HTML camuflado como `.png`).
  - Documentos `.docx`/`.xlsx` verificados como ZIP OOXML legítimo (`[Content_Types].xml`, `word/document.xml` / `xl/workbook.xml`).
- **Prevención de Path Traversal**: los archivos se almacenan siempre con claves UUID (`ev_<hex>.<ext>`), nunca usando el nombre original del usuario en rutas del sistema.
- **Cadena de custodia SHA-256**: cada evidencia calcula su huella criptográfica al subirse y puede verificarse en cualquier momento (`GET /api/v1/evidences/{id}/verify`).
- **Descarga segura**: cabeceras `Content-Disposition: attachment` y `X-Content-Type-Options: nosniff` para evitar XSS almacenado.

## 4. Seguridad del Módulo BYOAI (IA Local y Online)
- **Cifrado de API Keys en reposo**: las claves personales de Gemini/OpenAI/túneles se cifran en base de datos mediante **Fernet (AES-128-CBC + HMAC-SHA256)** derivado de `SECRET_KEY`. La API nunca devuelve la clave completa, solo una pista enmascarada (`AIza...7890`).
- **Protección Anti-SSRF**: los endpoints introducidos por el usuario bloquean esquemas distintos de `http`/`https`, credenciales embebidas en URL, rangos link-local/multicast y direcciones de metadatos cloud (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`).
- **Privacidad en archivos masivos (RGPD)**: el analizador de volcados de +55.000 páginas **anonimiza automáticamente correos, teléfonos, DNI/NIE, IBAN, tarjetas y secretos/contraseñas** antes de guardar extractos o enviarlos a cualquier LLM externo.

## 5. Cabeceras HTTP y Contenedor Hardened
- Middleware global con `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` y `Strict-Transport-Security` en producción.
- El `Dockerfile` ejecuta la aplicación bajo un usuario **no-root** (`appuser`).
- **Audit Trail inmutable**: cada acceso, intento fallido, subida de evidencia, análisis masivo y cambio de rol/plan queda registrado con fecha UTC, usuario e IP.
