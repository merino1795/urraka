<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Soberanía de Datos y Almacenamiento Privado (Zero-Leakage)

Para evitar fugas de datos en auditorías con documentación clasificada o volcados forenses sensibles (por ejemplo, un volcado de iPhone corporativo de 55.000 páginas), cada organización en **Urraka v2** puede elegir dónde se guardan sus archivos:

## Modos Disponibles (`GET/PUT /api/v1/storage-config`)

1. **`local_agent` — Bóveda en tu Equipo o Servidor Propio (Urraka Local Agent)**
   - Ejecutas `local-agent/agent.py` en tu ordenador o servidor privado de la empresa.
   - Los archivos y escaneos de +55.000 páginas **se procesan y guardan 100% en tu equipo**.
   - El SaaS (Render + Neon) **solo recibe metadatos, el hash SHA-256 y hallazgos anonimizados** (`POST /api/v1/evidences/controls/{id}/external` — con validación estricta de extensión, MIME allowlist, SHA-256 hexadecimal y `external_ref` seguro — y `POST /api/v1/analyzer/audits/{id}/register-edge`).
   - En cada inicio de sesión se solicita confirmar la IP/URL (para cubrir **IP dinámica**) y se avisa de que el acceso a archivos depende de que el agente esté encendido.

2. **`browser_local` — Almacenamiento Local en el Navegador (Zero-Cloud sin instalar nada)**
   - El navegador calcula el **SHA-256** localmente mediante `crypto.subtle.digest` y conserva el archivo en el equipo del auditor.
   - **0 bytes binarios** se suben a internet; solo se registra la cadena de custodia SHA-256 en la auditoría.

3. **`byos_s3` — Servidor Propio Compatible S3 (MinIO / Cloudflare R2 / Supabase / AWS S3)**
   - Cada organización conecta su propio bucket S3 privado.
   - Las claves `Access Key` y `Secret Key` se almacenan cifradas con **Fernet (HKDF-SHA256 / `FERNET_SECRET_KEY`)** y el backend envía los binarios directamente al bucket propiedad del cliente.

4. **`saas_cloud` — Nube Gestionada del SaaS**
   - Almacenamiento inmediato en Neon PostgreSQL (ideal para demos rápidas, equipos sin servidor propio o pruebas desde Flutter Android).
