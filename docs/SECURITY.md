<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Arquitectura de Seguridad — Urraka

Urraka está diseñado bajo principios de **Seguridad por Diseño (Security by Design)** y alineado con **OWASP Top 10** y **OWASP ASVS**.

## 1. Autenticación, Sesiones, 2FA y Recuperación Segura de Contraseñas
- **Hashing Argon2id** (`argon2-cffi`, parámetros OWASP: `time_cost=3`, `memory_cost=65536`, `parallelism=2`) con registro explícito de errores de hash anómalos.
- **Política de contraseñas robustas**: mínimo **12 caracteres** combinando mayúsculas, minúsculas, dígitos, símbolo especial, verificación de **entropía de Shannon (≥ 2.8 bits/carácter)** y bloqueo de contraseñas comunes.
- **JWT Access en Memoria + Cookie `HttpOnly` Refresh + Rotación**:
  - Algoritmo fijado estrictamente a `HS256` tanto al firmar como al verificar (prevención de *algorithm confusion*), caducidad corta (30 min access / 7 días refresh) y `SECRET_KEY` obligatoria de ≥32 caracteres aleatorios (bloquea el arranque en `APP_ENV=production` y `DEPLOYMENT_MODE=self_hosted` si se usa la clave de desarrollo).
  - En la Web SPA, el `access_token` reside **únicamente en memoria** (nunca en `sessionStorage` ni `localStorage`), mientras el `refresh_token` se gestiona mediante cookie **`HttpOnly; SameSite=Strict; Secure`** limitada a `Path=/api/v1/auth`.
  - **Rotación y revocación inmediata**: cada llamada a `/api/v1/auth/refresh` revoca el `jti` anterior; `/api/v1/auth/logout` revoca los tokens activos y limpia la cookie; y cualquier cambio o recuperación de contraseña invalida automáticamente las sesiones previas mediante la huella `pvh`.
- **Verificación de correo endurecida**: código de 6 dígitos vinculado criptográficamente al email (`SHA-256(email:code)`) y protegido con rate limiting (5 intentos / 15 min).
- **Doble Factor 2FA / MFA (TOTP RFC 6238)**: secreto cifrado en BD con Fernet (HKDF-SHA256), código QR SVG generado en servidor, ventana TOTP `±60s`, 6 códigos de recuperación de un solo uso (hash SHA-256) con **alerta por correo y registro en Audit Trail** cada vez que se consume un código de recuperación, y rate limiting en `/login/mfa`.
- **Recuperación de contraseña endurecida**:
  - Enlace firmado de un solo uso almacenado únicamente como **hash SHA-256** con caducidad configurable (`PASSWORD_RESET_TOKEN_MINUTES`, por defecto 30 minutos).
  - **Límite de frecuencia (cooldown)** por usuario (`PASSWORD_RESET_COOLDOWN_HOURS`, 24 h por defecto o 168 h para 1 recuperación semanal) y respuestas uniformes anti-enumeración de cuentas.
  - **Exigencia obligatoria de 2FA**: si la cuenta tiene 2FA activo, el enlace por correo **no permite cambiar la contraseña** sin aportar además un código TOTP válido o un código de recuperación.
- **Protección contra fuerza bruta y anti-spoofing de IP**: rate limiter por ventana deslizante (`IP + email`) con poda anti-DoS y cabeceras `Retry-After` / `X-RateLimit-*`. `X-Forwarded-For` solo se acepta cuando el peer pertenece a `TRUSTED_PROXIES` y la IP pasa validación estricta `ipaddress`. *(Para escalado horizontal multi-contenedor se recomienda respaldar el rate limiter con Redis).*

## 2. Arquitectura SaaS Multi-Tenant, RBAC y Zero-Access SuperAdmin (Anti-IDOR / Anti-BOLA)
- Cada organización dispone de un **`tenant_id`** único y aislado.
- Todas las consultas y operaciones sobre auditorías, controles, evidencias, análisis masivos, vulnerabilidades y logs validan estrictamente `resource.tenant_id == current_user.tenant_id`.
- **RBAC por organización**:
  - `owner` / `admin`: gestión de plan SaaS, renombrado de empresa, alta y edición de miembros (nombre, rol, estado y restablecimiento de contraseña), auditorías, personalización de informes y logs.
  - `dpo`: gestión de retención RGPD, auditorías, controles e informes.
  - `auditor`: creación/edición de auditorías, controles, evidencias, análisis IA e informes.
  - `viewer`: acceso exclusivamente de lectura y descarga de informes.
- **Muro Zero-Access para el Operador (`PLATFORM_ADMIN_EMAILS`)**: la consola de plataforma solo consulta contadores numéricos agregados, facturación, licencias y los tickets enviados explícitamente al canal de Soporte; nunca expone auditorías, hallazgos ni evidencias de clientes.

## 3. Seguridad de Archivos, Imágenes y Cadena de Custodia
- **Lista blanca estricta** de extensiones permitidas (imágenes raster y documentos ofimáticos/texto).
- **Validación de *Magic Bytes* y estructura interna**:
  - PDF verificado por cabecera `%PDF-`.
  - Imágenes verificadas por firma binaria + decodificación completa con `Pillow` (rechaza archivos polyglot o HTML camuflado como `.png`).
  - Documentos `.docx`/`.xlsx` verificados como ZIP OOXML legítimo (`[Content_Types].xml`, `word/document.xml` / `xl/workbook.xml`).
- **Saneamiento de avatares y logotipos corporativos**: las fotos de perfil (recortadas a `128×128` WebP) y los logotipos de empresa para informes (máx. `480×200` PNG) se re-codifican siempre con `Pillow`, **eliminando todos los metadatos EXIF/GPS** y limitando estrictamente el peso de subida (≤ 2 MB).
- **Prevención de Path Traversal**: los archivos de evidencia se almacenan siempre con claves UUID (`ev_<hex>.<ext>`), nunca usando el nombre original del usuario en rutas del sistema.
- **Cadena de custodia SHA-256**: cada evidencia calcula su huella criptográfica al subirse y puede verificarse en cualquier momento (`GET /api/v1/evidences/{id}/verify`).
- **Validación estricta de evidencias externas Zero-Leakage**: `POST /api/v1/evidences/controls/{id}/external` exige extensión en `ALLOWED_EXTENSIONS`, tipo MIME dentro de allowlist segura (bloquea `text/html`, `image/svg+xml`, scripts), hash SHA-256 hexadecimal de 64 caracteres y `external_ref` libre de `..`, `javascript:`, `data:` o `file://`.
- **Descarga segura**: cabeceras `Content-Disposition: attachment` y `X-Content-Type-Options: nosniff` para evitar XSS almacenado.

## 4. Seguridad del Módulo BYOAI, OSINT y Cifrado en Reposo
- **Separación criptográfica de claves (HKDF-SHA256)**: las claves Fernet (`AES-128-CBC + HMAC-SHA256`) pueden configurarse de forma independiente mediante `FERNET_SECRET_KEY` o derivarse con **HKDF-SHA256** separado de la clave JWT (manteniendo descifrado retrocompatible para secretos v1/legacy). La API nunca devuelve secretos en claro, solo pistas enmascaradas.
- **Protección Anti-SSRF (BYOAI y OSINT — cliente y servidor)**: validación en frontend y backend (tanto al probar conexión como en cada llamada LLM saliente) que exige `https://` en modo online, bloquea credenciales embebidas, IPs privadas/loopback/link-local/multicast (literal y tras resolución DNS), metadatos cloud (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`) y deshabilita redirecciones HTTP (`follow_redirects=False`).
- **Privacidad en archivos masivos y configuraciones (RGPD)**: el analizador de volcados de +55.000 páginas y los colectores de auditoría de servidores (`.sh` en Linux y `.bat` doble clic sin permisos elevados en Windows) **anonimizan automáticamente correos, teléfonos, DNI/NIE, IBAN, tarjetas y secretos/contraseñas** antes de guardar extractos o enviarlos a cualquier LLM externo.

## 5. Cabeceras HTTP, Frontend Hardened y Contenedor
- Middleware global con `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` y `Strict-Transport-Security` en `production` y `self_hosted`.
- **CORS estricto**: `CORS_ORIGINS` rechaza comodines (`*`) al arrancar en producción; en frontend, todos los parámetros de ruta pasan por `safePathSeg()` (`encodeURIComponent` + anti-traversal), las respuestas OSINT se validan en tiempo de ejecución y todos los enlaces externos usan `rel="noopener noreferrer"`.
- El `Dockerfile` ejecuta la aplicación bajo un usuario **no-root** (`appuser`) con límites Uvicorn (`--h11-max-incomplete-event-size 16384 --limit-concurrency 200`), y el pipeline CI ejecuta `npm audit --omit=dev --audit-level=high` junto con `pytest`.
- **Audit Trail inmutable**: cada acceso, cierre de sesión, intento fallido, uso de código de recuperación 2FA, recuperación de contraseña, borrado de cuenta/miembro/tenant, subida de evidencia/logo, respuesta de ticket de soporte, análisis masivo y cambio de rol/plan queda registrado con fecha UTC, usuario e IP.
