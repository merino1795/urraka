# Urraka Field (App Android en Flutter)

Aplicación móvil complementaria en **Flutter** con estética **Obsidian Glass** y escudo oficial de **Urraka**, diseñada para trabajar en campo recopilando evidencias, respondiendo el **Test Rápido** y dejando todo sincronizado en tiempo real para emitir los informes en **Urraka Web**.

## Funcionalidades incluidas
- **Login seguro + 2FA + Recuperación de contraseña**: almacenamiento cifrado de tokens en Android Keystore (`flutter_secure_storage`), renovación automática con rotación de `refresh_token`, cierre de sesión con revocación en servidor (`/logout`), soporte completo para **doble factor (2FA TOTP `±60s` / códigos de recuperación con alertas)** y enlace de recuperación por correo.
- **Test Rápido Sencillo en Campo (75 preguntas claras)**: responde las mismas preguntas cotidianas que en la web (ENS, ISO 27001, RGPD, NIS2), con guardado local automático, filtro de pendientes y **Diagnóstico de Brechas por Normativa**.
- **Captura de Evidencias SHA-256 y Verificación en 1 Toque**: fotos de cámara, galería y documentos (`PDF`, `DOCX`, `XLSX`, `TXT`, `CSV`, `PNG`, `JPG`, `WebP`) con soporte Zero-Leakage para **Agente Local**, listado de evidencias subidas y comprobación de integridad **SHA-256**.
- **Evaluación in situ + Nerdix IA**: estado del control, madurez 0–5, notas de campo, hallazgos, recomendaciones y redacción asistida con **Nerdix** (Motor integrado, Ollama/LM Studio local o Gemini/OpenAI).
- **Mi Perfil y Soporte**: editar nombre, cambiar foto de perfil (cámara o galería, optimizada sin EXIF), cambiar contraseña, abrir tickets de soporte y leer las respuestas del equipo Urraka.

## Cómo compilar y ejecutar en Android
```powershell
cd mobile
flutter pub get
flutter test
flutter run
# O generar APK de instalación:
flutter build apk --release
```
> - **Servidor por defecto (Render):** `https://urraka-saas-zxqi.onrender.com` (editable desde el botón **«Servidor»** en la pantalla de inicio de sesión)
> - **Emulador Android contra backend local:** `http://10.0.2.2:8000`
> - **Móvil físico en red local:** IP de tu PC (`http://192.168.x.x:8000`)
