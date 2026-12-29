<p align="left">
  <img src="../branding/urraka-wordmark.svg" alt="Urraka" height="58" />
</p>

# Flujo de Trabajo en Equipo con Git y GitHub (1 a 5 Integrantes)

Para que las contribuciones de todos los miembros del equipo queden reflejadas de forma limpia, verificable y profesional en GitHub:

## 1. Estrategia de Ramas (GitHub Flow)
- `main`: rama estable y desplegable en Render (proteger con Pull Request obligatoria).
- `feat/<area>-<descripcion>`: una rama por funcionalidad o integrante.

### Ejemplo de reparto para un equipo de 3 a 5 personas
| Integrante | Rama sugerida | Responsabilidad principal |
| --- | --- | --- |
| Persona 1 | `feat/backend-saas-security` | FastAPI, Neon PostgreSQL, Argon2id, Multi-Tenant SaaS, RBAC y tests |
| Persona 2 | `feat/massive-ai-analyzer` | Analizador streaming +55.000 págs, redacción PII, BYOAI Local/Online e informes PDF/DOCX |
| Persona 3 | `feat/frontend-web` | Dashboard React + TypeScript, modal IA dinámica, bóveda SHA-256 y panel SaaS |
| Persona 4 | `feat/flutter-mobile-app` | App Android Flutter (cámara, documentos, notas de campo y conexión IA) |
| Persona 5 | `docs/security-and-deploy` | Despliegue Render + Neon, pruebas E2E, `SECURITY.md`, CI/CD y vídeo/presentación |

## 2. Convención de Commits (Conventional Commits)
Usa mensajes claros y atómicos:
- `feat(analyzer): add streaming O(1) RAM scanner for 55k-page PDFs`
- `feat(byoai): add local AI login prompt for dynamic IP verification`
- `fix(security): enforce anti-SSRF validation on custom AI endpoints`
- `test(saas): add cross-tenant isolation and RBAC pytest coverage`
- `docs(deploy): add Render + Neon free-tier deployment guide`

## 3. Comandos paso a paso para cada integrante
```bash
# 1. Actualizar main y crear rama propia
git checkout main
git pull origin main
git checkout -b feat/mi-funcionalidad

# 2. Trabajar, probar y hacer commits atómicos
git add .
git commit -m "feat(frontend): mejorar vista de cadena de custodia SHA-256"

# 3. Subir rama y abrir Pull Request en GitHub
git push -u origin feat/mi-funcionalidad
```
En GitHub, otro compañero revisa la PR, comprueba que **GitHub Actions CI** (tests backend + build frontend) esté en verde y hace *Merge*.
