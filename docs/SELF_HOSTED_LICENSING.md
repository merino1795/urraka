<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Modelo Dual: SaaS Demo en la Nube + Servidor Propio del Cliente (Control de Suscripción Ed25519)

Urraka opera con **un único código fuente** en dos modos de despliegue complementarios pensados para comercializar la plataforma de forma segura:

---

## 1. Modo 1 — `DEPLOYMENT_MODE=saas_demo` (Tu Web Pública en Render + Neon)
Es la instancia pública que colgáis en internet para que **posibles clientes prueben la herramienta** y para que vosotros **gestionéis sus licencias cuando contraten**:
- Los prospectos se registran en 10 segundos y prueban ENS, ISO 27001, RGPD, NIS2, el analizador de +55.000 páginas y los informes PDF/DOCX.
- Desde la pestaña **SaaS Equipo, Licencias y RGPD**, vuestro equipo emite licencias criptográficas **Ed25519**, consulta el *heartbeat* de cada cliente conectado, renueva suscripciones o las **revoca al instante por impago**.

## 2. Modo 2 — `DEPLOYMENT_MODE=self_hosted` (En el Propio Servidor del Cliente)
Cuando un cliente contrata la versión **Enterprise / On-Premise**, despliega el paquete [`deploy/self-hosted/docker-compose.selfhosted.yml`](../deploy/self-hosted/docker-compose.selfhosted.yml) en su propia infraestructura:
```bash
cd deploy/self-hosted
cp .env.selfhosted.example .env
# Rellenar SECRET_KEY, FERNET_SECRET_KEY (recomendado), CORS_ORIGINS explícito, LICENSE_PUBLIC_KEY y LICENSE_KEY
docker compose -f docker-compose.selfhosted.yml up -d
# Con IA local Ollama en el mismo servidor privado:
docker compose -f docker-compose.selfhosted.yml --profile with-local-ai up -d
```
- **100% de privacidad real**: PostgreSQL, evidencias, volcados de +55.000 páginas e IA local corren exclusivamente en la red del cliente.
- **Guardrails obligatorios en Self-Hosted**: la aplicación bloquea el arranque si `SECRET_KEY` conserva el valor de desarrollo o si `CORS_ORIGINS` incluye `*`, y activa automáticamente HSTS (`Strict-Transport-Security`).

---

## 3. ¿Cómo se Controla la Suscripción sin Acceder a los Datos del Cliente?

### Capa 1 — Firma Criptográfica Asimétrica Ed25519 (Anti-Manipulación)
- Vuestro servidor guarda la **Clave Privada Ed25519** (`LICENSE_SIGNING_PRIVATE_KEY`), que **nunca** se entrega al cliente.
- Cada licencia tiene el formato `URK1.<payload_base64url>.<firma_ed25519>` e incluye: cliente, plan, `max_users`, `max_audits`, `expires_at` y `grace_days`.
- Si un cliente intenta modificar la fecha de expiración o el límite de usuarios, la verificación criptográfica con la **Clave Pública** falla inmediatamente.

### Capa 2 — Heartbeat Online + Revocación Remota + Resiliencia Offline
- La instancia del cliente llama periódicamente a `POST https://urraka-saas-zxqi.onrender.com/api/v1/licensing/verify` enviando **únicamente** su `license_token` y versión (cero datos de auditorías ni PII!).
- Si canceláis o **revocáis** una licencia desde vuestro panel SaaS (`POST /api/v1/licensing/{id}/revoke`), la instancia del cliente queda bloqueada al siguiente chequeo.
- Si hay un corte puntual de internet, la firma Ed25519 sigue validando localmente hasta `expires_at + grace_days` para no interrumpir operaciones críticas.

### Capa 3 — Degradación Legal a Solo Lectura (Cumplimiento RGPD/ENS)
- Cuando una suscripción expira o se revoca, la instancia Self-Hosted devuelve `HTTP 402 Payment Required` al intentar crear auditorías, ejecutar análisis IA o exportar nuevos informes, pero **nunca secuestra ni borra los datos del cliente**, manteniendo acceso de lectura y exportación RGPD hasta que active su nueva clave de renovación (`POST /api/v1/licensing/activate`).
