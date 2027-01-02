<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Sistema de Usuarios y Protección de Datos (RGPD / LOPDGDD)

Urraka no solo ayuda a otras empresas a cumplir el RGPD: **su propia arquitectura de usuarios y datos cumple el Reglamento (UE) 2016/679 (RGPD) y la LO 3/2018 (LOPDGDD) desde el diseño (Art. 25)**.

---

## 1. Modelo de Usuarios, Aislamiento Multi-Tenant y Matriz RBAC

Cada organización cliente recibe un **`tenant_id`** independiente. Ningún usuario puede leer ni modificar recursos fuera de su organización (verificado en cada endpoint y validado con pruebas automáticas anti-IDOR).

| Rol | Editar Mi Perfil (Nombre, Avatar, Contraseña) | Gestión Empresa, Plan y Miembros (Nombre/Rol/Reset) | Configurar BYOS / Retención RGPD | Crear/Editar Auditorías, Evidencias e Informes | Ver Auditorías, Informes y Audit Logs |
| --- | :---: | :---: | :---: | :---: | :---: |
| **`owner`** (Responsable) | Sí (+ eliminar cuenta/org) | Sí (+ eliminar miembros) | Sí | Sí | Sí |
| **`admin`** (Administrador) | Sí (+ eliminar cuenta) | Sí (excepto `owner`) | Sí | Sí | Sí |
| **`dpo`** (Delegado Protección Datos) | Sí | Solo lectura | Sí (retención y privacidad) | Sí | Sí |
| **`auditor`** (Auditor técnico) | Sí | No | No | Sí | Sí |
| **`viewer`** (Dirección / Cliente) | Sí | No | No | No (solo lectura) | Sí |

---

## 2. Registro de Actividades de Tratamiento (RAT — Art. 30 RGPD) de Urraka

| Tratamiento | Finalidad | Base Jurídica (Art. 6) | Categorías de Datos | Plazo de Conservación |
| --- | --- | --- | --- | --- |
| **Gestión de cuentas y perfiles SaaS** | Autenticación, 2FA, recuperación de contraseña, RBAC y cuotas del workspace | Ejecución de contrato (Art. 6.1.b) | Email corporativo, nombre, avatar optimizado sin EXIF (`128×128`), rol, organización, hash Argon2id | Duración de la cuenta + supresión inmediata bajo solicitud |
| **Evidencias, auditorías e informes** | Documentación ENS/ISO27001/RGPD/NIS2 y emisión de informes con branding corporativo | Encargado de tratamiento (Art. 28) / Interés legítimo | Metadatos de control, logotipo de empresa sin EXIF, hashes SHA-256 y archivos (o **0 bytes en nube** en modo soberano) | Configurable por organización (`retention_days`, por defecto 365 días) |
| **Soporte técnico y tickets** | Atención a incidencias y respuestas desde la app / correo corporativo | Ejecución de contrato (Art. 6.1.b) | Email del solicitante, asunto, mensaje y respuestas del equipo de soporte | Durante la relación contractual y plazos legales aplicables |
| **Registro de seguridad (Audit Trail)** | Trazabilidad forense, detección de intrusiones y cumplimiento ENS | Obligación legal / Interés legítimo (Art. 6.1.f) | Email (anonimizado si hay supresión), IP, acción, marca temporal UTC | Según política del tenant; anonimización irreversible ante Art. 17 |
| **Preferencias BYOAI / BYOS** | Conectar IA o almacenamiento propio del usuario | Consentimiento explícito (Art. 6.1.a) | URL endpoint y claves cifradas con Fernet AES+HMAC | Hasta revocación o borrado de cuenta |

---

## 3. Derechos ARCO-POL Implementados Técnicamente

Urraka implementa controles reales y autogestionables para que cualquier usuario ejerza sus derechos sin intervención manual:

1. **Derecho de Acceso y Portabilidad (Art. 15 y 20 RGPD)** — `GET /api/v1/privacy/export-my-data`
   - Genera y descarga un JSON estructurado y legible por máquina con el perfil del usuario, consentimientos registrados, preferencias de IA (sin secretos en claro) e historial de actividad propia.
2. **Derecho de Rectificación (Art. 16 RGPD)** — `PATCH /api/v1/auth/me`, `POST /api/v1/auth/me/avatar` y `PATCH /api/v1/privacy/profile`
   - Permite corregir nombre completo, imagen de perfil (recortada y limpia de metadatos EXIF) y contraseña de forma inmediata quedando rastro en el audit log. El `owner`/`admin` puede además actualizar el nombre de la organización (`PATCH /api/v1/tenant`).
3. **Derecho de Supresión / "Derecho al Olvido" (Art. 17 RGPD)** — `DELETE /api/v1/privacy/delete-my-account`, `DELETE /api/v1/tenant/members/{id}` y `DELETE /api/v1/platform-admin/tenants/{id}`
   - Desde **Mi Perfil**, cualquier usuario puede eliminar su cuenta confirmando su contraseña y escribiendo `ELIMINAR` (los `owner` pueden elegir eliminar solo su cuenta o la organización completa si corresponde).
   - Elimina el registro del usuario, destruye sus API Keys cifradas y **anonimiza criptográficamente** sus entradas históricas en `audit_logs` (`anon_<sha256>@redacted.local` e IP `0.0.0.0`), conciliando el derecho al olvido con la integridad forense exigida por el ENS.
   - Los `owner`/`admin` pueden dar de baja miembros del equipo y el SuperAdmin de plataforma puede dar de baja organizaciones completas en el panel Zero-Access.
4. **Consentimiento Verificable (Art. 7 RGPD)** — `POST /api/v1/privacy/consent`
   - Tabla `privacy_consents` que registra finalidad (`core_service`, `ai_processing`, `local_sovereignty`), versión de política, estado, IP y fecha UTC.
5. **Limitación del Plazo de Conservación (Art. 5.1.e RGPD)** — `PATCH /api/v1/privacy/retention`
   - Configurable entre 30 y 3.650 días por `owner`, `admin` o `dpo`.

---

## 4. Privacidad desde el Diseño y Medidas Técnicas (Art. 25 y Art. 32 RGPD)

- **Minimización radical (Zero-Leakage)**: si el cliente elige `local_agent` o `browser_local`, las evidencias y volcados confidenciales **nunca abandonan su PC o servidor**.
- **Eliminación automática de EXIF**: tanto los avatares de usuario como los logotipos corporativos subidos para informes se re-codifican en servidor con Pillow eliminando coordenadas GPS, cámara y metadatos personales.
- **Anonimización automática previa a la IA (PII Scrubbing)**: antes de enviar extractos de documentos masivos a cualquier LLM online, se enmascaran automáticamente emails, teléfonos españoles, DNI/NIE, IBAN, tarjetas y contraseñas/tokens.
- **Cifrado de credenciales y contraseñas**: **Argon2id** (mínimo 12 caracteres + entropía de Shannon) para contraseñas, sesiones web con `access_token` solo en memoria + cookie `HttpOnly; SameSite=Strict` para refresh con rotación, y **Fernet (AES-128-CBC + HMAC-SHA256)** derivado vía **HKDF-SHA256** (o clave independiente `FERNET_SECRET_KEY`) para API Keys de IA, secretos 2FA y credenciales S3/BYOS.
- **Transferencias internacionales**: si el usuario opta por **IA Local (Ollama/LM Studio) + Almacenamiento Local**, el flujo de datos es **100% UE / On-Premise sin transferencias internacionales**.
- **Protocolo de Brechas (Art. 33 y 34 RGPD)**: ante incidente de seguridad, evaluación de impacto inmediato, registro interno, contención/revocación de tokens y notificación a la **AEPD en menos de 72 horas** si existe riesgo para los derechos y libertades de los interesados.
