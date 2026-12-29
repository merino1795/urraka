# Urraka Field (App Android en Flutter)

Aplicación móvil complementaria en **Flutter** conectada a la misma API SaaS de **Urraka** para recopilar evidencias de auditoría en campo (fotos de racks/CPD, documentos, notas in situ y redacción asistida por IA).

## Funcionalidades incluidas
- **Login seguro** con almacenamiento cifrado de tokens en Android Keystore (`flutter_secure_storage`) y URL configurable (Render o local).
- **Verificación de IA en cada inicio de sesión**: diálogo automático que avisa sobre la dependencia del servidor activo en **IA Local** (Ollama/LM Studio) y permite actualizar la **IP dinámica** o probar la conexión en vivo antes de empezar.
- **Captura directa en campo**: cámara de fotos, galería y selector de documentos (`PDF`, `DOCX`, `XLSX`, `TXT`, `CSV`, `PNG`, `JPG`) etiquetados con `source=mobile` y protegidos con **SHA-256**.
- **Sincronización instantánea**: evaluación de controles (estado, madurez 0–5, notas de campo) y botón **"Redactar con IA"** directamente desde el móvil.

## Cómo compilar y ejecutar en Android
```powershell
cd mobile
flutter create --platforms=android .
flutter pub get
flutter run
```
> En `android/app/src/main/AndroidManifest.xml`, recuerda incluir `<uses-permission android:name="android.permission.INTERNET" />` y `<uses-permission android:name="android.permission.CAMERA" />`.
> - Emulador Android contra backend local: usa `http://10.0.2.2:8000`
> - Producción en Render: usa `https://tu-app.onrender.com`
