# Urraka Sovereign Local Vault Agent

Agente ligero y soberano diseñado para ejecutarse **en el propio ordenador o servidor privado del cliente**, garantizando **cero fugas de datos hacia la nube**:

- Almacena documentos e imágenes de evidencias únicamente en tu disco local (`./sovereign_vault`), validando *magic bytes* y calculando **SHA-256**.
- Ejecuta el **escáner streaming O(1) RAM de archivos masivos (+55.000 páginas, hasta 20 GB en disco)** y el **auditor local de configuraciones de servidor (`POST /defensive/scan-configs`)** censurando contraseñas y PII antes de salir de tu máquina.
- Protegido opcionalmente mediante token de emparejamiento (`URRAKA_AGENT_TOKEN`) y CORS restringido.

## Arranque en 1 comando
```powershell
cd local-agent
pip install -r requirements.txt
# Opcional: protege el agente con un token secreto
$env:URRAKA_AGENT_TOKEN="mi-token-privado-seguro"
uvicorn agent:app --host 0.0.0.0 --port 8787
```

Si usas Urraka desplegado en Render y tienes **IP dinámica**, expón tu agente de forma cifrada con:
```bash
cloudflared tunnel --url http://localhost:8787
```
Y confirma la URL en el asistente **"Conectar tu Entorno Local"** que aparece en cada inicio de sesión.
