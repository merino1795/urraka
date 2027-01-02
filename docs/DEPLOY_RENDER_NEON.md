<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Guía de Despliegue Gratuito: Render + Neon PostgreSQL (+ SMTP, Stripe y R2 opcionales)

Urraka está empaquetado con un **Dockerfile multi-etapa** que compila el frontend React y lo sirve junto a la API FastAPI en **un único Web Service gratuito de Render**, evitando problemas de CORS y dobles arranques en frío.

## Paso 1: Crear la base de datos gratuita en Neon (PostgreSQL)
1. Crea una cuenta gratuita en [neon.tech](https://neon.tech) y crea un nuevo proyecto (región recomendada: `EU Central / Frankfurt`).
2. Copia la **Connection String** (formato `postgresql://usuario:password@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`).
   > Urraka normaliza automáticamente `postgresql://` a `postgresql+psycopg://`, usa `pool_pre_ping=True` para tolerar el modo *scale-to-zero* de Neon y aplica migraciones idempotentes (`_ensure_v2_columns`) al arrancar.

## Paso 2: Desplegar en Render (Plan Free)
1. Sube este repositorio a GitHub.
2. En [render.com](https://render.com), pulsa **New + → Blueprint** (detecta `render.yaml` automáticamente) o **Web Service → Docker**.
3. Configura las variables de entorno obligatorias en Render:
   - `APP_ENV` = `production`
   - `SECRET_KEY` = (generada automáticamente o con `python -c "import secrets; print(secrets.token_urlsafe(64))"`) — *el arranque se bloquea si se deja la clave de desarrollo*
   - `FERNET_SECRET_KEY` = *(recomendado: clave aleatoria independiente de 64 chars para cifrado Fernet de API Keys/2FA/S3; si se omite se deriva con HKDF-SHA256)*
   - `DATABASE_URL` = *(tu cadena de conexión de Neon)*
   - `CORS_ORIGINS` = `https://urraka-saas-zxqi.onrender.com` *(o tu dominio propio; nunca `*` en producción)*
   - `PUBLIC_APP_URL` = `https://urraka-saas-zxqi.onrender.com` *(necesaria para los enlaces de recuperación de contraseña y el escudo corporativo en los correos HTML)*
   - `TRUSTED_PROXIES` = `127.0.0.1,::1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16` *(proxies de confianza para `X-Forwarded-For`)*
   - `PLATFORM_ADMIN_EMAILS` = `tu-correo-operador@tuempresa.com` *(habilita el Panel Operador Zero-Access y la bandeja de respuestas a tickets de soporte)*
   - `STORAGE_BACKEND` = `database` *(guarda evidencias en Neon para no perder archivos al reiniciarse el contenedor gratuito de Render)*
   - `MAX_LARGE_ANALYSIS_MB` = `500`

## Paso 3 (Recomendado): Configurar Correo Corporativo SMTP/TLS
Para que funcionen los correos reales con la plantilla HTML corporativa de Urraka (verificación de registro, enlaces de recuperación de contraseña y respuestas a tickets desde el panel Admin):
- `SMTP_HOST` = ej. `smtp.resend.com`, `smtp-relay.brevo.com` o tu servidor SMTP
- `SMTP_PORT` = `587` (TLS) o `465` (SSL)
- `SMTP_USER` / `SMTP_PASSWORD` = tus credenciales SMTP
- `SMTP_FROM_EMAIL` = `no-reply@tudominio.com`
- `SMTP_USE_TLS` = `true`
- `SUPPORT_EMAIL` = `soporte@tudominio.com`
- `PASSWORD_RESET_TOKEN_MINUTES` = `30` *(caducidad del enlace)*
- `PASSWORD_RESET_COOLDOWN_HOURS` = `24` *(1 recuperación al día; usa `168` para 1 vez por semana)*

## Paso 4 (Opcional): Escalar almacenamiento con Cloudflare R2 o Supabase Storage
Si quieres guardar gigabytes de evidencias sin ocupar los 0,5 GB gratuitos de Neon:
- **Cloudflare R2** (10 GB gratis/mes) o **Supabase Storage S3** (1 GB gratis sin tarjeta).
- Configura estas 5 variables en Render:
  - `STORAGE_BACKEND=s3`
  - `S3_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com`
  - `S3_BUCKET_NAME=urraka-evidences`
  - `S3_ACCESS_KEY_ID=...`
  - `S3_SECRET_ACCESS_KEY=...`

## Paso 5 (Opcional): Activar Pagos Reales con Stripe Checkout
Sin variables de Stripe, Urraka funciona en **Modo Sandbox** para demostraciones. Para cobros reales:
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` y `STRIPE_PRICE_ENTERPRISE`.

## Paso 6: Conectar tu IA Local (Ollama / LM Studio) desde Render o desde casa
- **En red local / desarrollo**: introduce directamente `http://127.0.0.1:11434` (Ollama) o `http://192.168.1.X:1234/v1` (LM Studio; Urraka normaliza `/v1` automáticamente y desactiva el razonamiento infinito en Qwen3).
- **Si Urraka está desplegado en Render**: Render está en internet y no puede ver tu IP privada `192.168.x.x`. Expón tu Ollama temporalmente con un túnel HTTPS gratuito:
  ```bash
  cloudflared tunnel --url http://localhost:11434
  ```
  Copia la URL `https://xxxx.trycloudflare.com` en el modal **"Conectar a Nerdix (IA) para esta sesión"** (solo se muestra automáticamente al iniciar sesión si aún no configuraste IA o si usas IA local por túnel remoto).

## Paso 7: Conectar la App Android (`Urraka Field` · Flutter)
1. Compila o instala el APK release (`cd mobile && flutter build apk --release`).
2. Abre la app `Urraka Field` en tu móvil Android (viene preconfigurada contra `https://urraka-saas-zxqi.onrender.com`, editable desde el botón **«Servidor»** del login si usas otra URL o `http://10.0.2.2:8000` en emulador).
3. Inicia sesión (soporta 2FA y recuperación de contraseña): todas las fotos de cámara, documentos, Test Rápido sencillo y notas de campo se sincronizarán en tiempo real con SHA-256 hacia tu auditoría web.
