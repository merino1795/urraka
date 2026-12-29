<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Guía de Despliegue Gratuito: Render + Neon PostgreSQL (+ R2/Supabase opcional)

Urraka está empaquetado con un **Dockerfile multi-etapa** que compila el frontend React y lo sirve junto a la API FastAPI en **un único Web Service gratuito de Render**, evitando problemas de CORS y dobles arranques en frío.

## Paso 1: Crear la base de datos gratuita en Neon (PostgreSQL)
1. Crea una cuenta gratuita en [neon.tech](https://neon.tech) y crea un nuevo proyecto (región recomendada: `EU Central / Frankfurt`).
2. Copia la **Connection String** (formato `postgresql://usuario:password@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`).
   > Urraka normaliza automáticamente `postgresql://` a `postgresql+psycopg://` y usa `pool_pre_ping=True` para tolerar el modo *scale-to-zero* de Neon.

## Paso 2: Desplegar en Render (Plan Free)
1. Sube este repositorio a GitHub.
2. En [render.com](https://render.com), pulsa **New + → Blueprint** (detecta `render.yaml` automáticamente) o **Web Service → Docker**.
3. Configura las variables de entorno en Render:
   - `APP_ENV` = `production`
   - `SECRET_KEY` = (generada automáticamente o con `python -c "import secrets; print(secrets.token_urlsafe(64))"`)
   - `DATABASE_URL` = *(tu cadena de conexión de Neon)*
   - `CORS_ORIGINS` = `https://tu-servicio.onrender.com`
   - `STORAGE_BACKEND` = `database` *(guarda evidencias en Neon para no perder archivos al reiniciarse el contenedor gratuito de Render)*
   - `MAX_LARGE_ANALYSIS_MB` = `500`

## Paso 3 (Opcional): Escalar almacenamiento gratuito con Cloudflare R2 o Supabase Storage
Si quieres guardar gigabytes de evidencias sin ocupar los 0,5 GB gratuitos de Neon:
- **Cloudflare R2** (10 GB gratis/mes) o **Supabase Storage S3** (1 GB gratis sin tarjeta).
- Cambia estas 5 variables en Render:
  - `STORAGE_BACKEND=s3`
  - `S3_ENDPOINT_URL=https://<account-id>.r2.cloudflarestorage.com`
  - `S3_BUCKET_NAME=urraka-evidences`
  - `S3_ACCESS_KEY_ID=...`
  - `S3_SECRET_ACCESS_KEY=...`

## Paso 4: Conectar tu IA Local (Ollama / LM Studio) desde Render o desde casa
- **En red local / desarrollo**: introduce directamente `http://127.0.0.1:11434` (Ollama) o `http://192.168.1.X:1234/v1` (LM Studio).
- **Si Urraka está desplegado en Render**: Render está en internet y no puede ver tu IP privada `192.168.x.x`. Expón tu Ollama temporalmente con un túnel HTTPS gratuito:
  ```bash
  cloudflared tunnel --url http://localhost:11434
  ```
  Copia la URL `https://xxxx.trycloudflare.com` en el modal **"Conectar tu IA para esta sesión"** que aparece automáticamente en cada inicio de sesión.

## Paso 5: Conectar la App Android (Flutter)
1. Abre la app `Urraka Field` en tu móvil Android o emulador.
2. En el campo **URL Servidor Urraka**, pon `https://tu-servicio.onrender.com` (o `http://10.0.2.2:8000` si usas emulador local).
3. Inicia sesión: todas las fotos de cámara, documentos y notas de campo se sincronizarán en tiempo real con SHA-256 hacia tu auditoría.
