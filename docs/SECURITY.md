<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Arquitectura de Seguridad — Urraka

Urraka está diseñado bajo principios de **Seguridad por Diseño (Security by Design)** y alineado con **OWASP Top 10** y **OWASP ASVS**.

## 1. Autenticación, 2FA y Recuperación Segura de Contraseñas
- **Hashing Argon2id** (`argon2-cffi`, parámetros OWASP: `time_cost=3`, `memory_cost=65536`, `parallelism=2`).
- **Política de contraseñas robustas**: mínimo 10 caracteres combinando mayúsculas, minúsculas, dígitos y símbolo especial.
- **JWT Access + Refresh Tokens** con algoritmo fijado estrictamente a `HS256` (prevención de *algorithm confusion*), caducidad corta (30 min access / 7 días refresh) y `SECRET_KEY` obligatoria de ≥32 caracteres aleatorios en producción (`APP_ENV=production`).
- **Doble Factor 2FA / MFA (TOTP RFC 6238)**: secreto cifrado en BD con Fernet, código QR SVG generado en servidor y 6 códigos de recuperación de un solo uso almacenados mediante hash SHA-256.
- **Recuperación de contraseña endurecida**:
  - Enlace firmado de un solo uso almacenado únicamente como **hash SHA-256** con caducidad configurable (`PASSWORD_RESET_TOKEN_MINUTES`, por defecto 30 minutos).
  - **Límite de frecuencia (cooldown)** por usuario (`PASSWORD_RESET_COOLDOWN_HOURS`, 24 h por defecto o 168 h para 1 recuperación semanal) y respuestas uniformes anti-enumeración de cuentas.
  - **Exigencia obligatoria de 2FA**: si la cuenta tiene 2FA activo, el enlace por correo **no permite cambiar la contraseña** sin aportar además un código TOTP válido o un código de recuperación.
- **Protección contra fuerza bruta**: rate limiter por ventana deslizante (`IP + email`) que bloquea con HTTP `429 Too Many Requests`.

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
- **Descarga segura**: cabeceras `Content-Disposition: attachment` y `X-Content-Type-Options: nosniff` para evitar XSS almacenado.

## 4. Seguridad del Módulo BYOAI, OSINT y Cifrado en Reposo
- **Separación criptográfica de claves**: las claves Fernet (`AES-128-CBC + HMAC-SHA256`) se derivan con separación de dominio distinta a la firma JWT para cifrar API Keys de IA, secretos TOTP y credenciales S3/BYOS. La API nunca devuelve secretos en claro, solo pistas enmascaradas.
- **Protección Anti-SSRF (BYOAI y OSINT)**: los endpoints y dominios introducidos por el usuario bloquean esquemas distintos de `http`/`https`, credenciales embebidas, IPs privadas/loopback/link-local/multicast (salvo modo local explícito) y direcciones de metadatos cloud (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`).
- **Privacidad en archivos masivos y configuraciones (RGPD)**: el analizador de volcados de +55.000 páginas y los scripts de auditoría de servidores **anonimizan automáticamente correos, teléfonos, DNI/NIE, IBAN, tarjetas y secretos/contraseñas** antes de guardar extractos o enviarlos a cualquier LLM externo.

## 5. Cabeceras HTTP y Contenedor Hardened
- Middleware global con `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` y `Strict-Transport-Security` en producción.
- El `Dockerfile` ejecuta la aplicación bajo un usuario **no-root** (`appuser`).
- **Audit Trail inmutable**: cada acceso, intento fallido, recuperación de contraseña, subida de evidencia/logo, respuesta de ticket de soporte, análisis masivo y cambio de rol/plan queda registrado con fecha UTC, usuario e IP.
