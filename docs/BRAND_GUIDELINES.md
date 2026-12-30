<p align="center">
  <img src="../branding/urraka-banner.svg" alt="Urraka & Nerdix Banner" width="100%" />
</p>

# Manual de Identidad de Marca — Urraka & Nerdix

## Identidad Visual Oficial

| Escudo Transparente (App y Correos) | Sello Completo (512×512) | Nerdix (Asistente IA) | Logotipo Horizontal |
| :---: | :---: | :---: | :---: |
| <img src="../branding/urraka-shield.svg" alt="Escudo Urraka" width="110" /> | <img src="../branding/urraka-logo.svg" alt="Logo Urraka" width="130" /> | <img src="../branding/nerdix-avatar.svg" alt="Logo Nerdix" width="130" /> | <img src="../branding/urraka-wordmark.svg" alt="Wordmark Urraka" width="240" /> |

## 1. Concepto de Marca
- **Urraka** (*la plataforma*): inspirada en la urraca, un ave inteligente, atenta y protectora de sus objetos valiosos. En ciberseguridad simboliza **recopilar, custodiar y proteger cada evidencia crítica** (documentos, capturas, volcados forenses y firmas SHA-256) bajo una bóveda segura y soberana.
- **Nerdix** (*el asistente de IA*): el especialista técnico cercano y riguroso que traduce la normativa (**ENS, ISO 27001, RGPD y NIS2**) a acciones claras para cualquier perfil.

---

## 2. Sistema de Diseño «Obsidian & Ink Glass»

La interfaz web sigue una estética sobria y profesional alejada de degradados estridentes:

| Rol | Nombre | Valor | Uso recomendado |
| --- | --- | --- | --- |
| **Lienzo Base** | Obsidian Ink | `#080B10` | Fondo de aplicación y correos corporativos |
| **Paneles Glass** | Translucent Slate | `rgba(17,24,36,0.52)` + `blur(20px)` | Tarjetas, barra lateral, barra superior y modales con brillo especular suave |
| **Acento Primario (Urraka)** | Precision Cyan | `#22D3EE` | Indicadores activos, foco, borde del escudo, KPIs y códigos destacados |
| **Acento Custodia / OK** | Shield Emerald | `#10B981` | Controles conformes, SHA-256 íntegro, 2FA activo, Zero-Leakage |
| **Acento IA (Nerdix)** | Neural Violet | `#8B5CF6` | Acciones de Nerdix IA, consola SuperAdmin y licencias Ed25519 |
| **Alerta / Incumplimiento** | Warning Amber / Risk Red | `#F59E0B` / `#EF4444` | Brechas normativas, alertas phishing y vulnerabilidades críticas |
| **Texto Principal / Secundario** | Pure Ice / Cool Slate | `#F8FAFC` / `#94A3B8` | Jerarquía tipográfica con contraste AA/AAA |

### Movimiento e Interacción
- **Fondo dinámico (`DynamicBackdrop`)**: atmósfera suave reactiva con inercia al puntero y deriva de color al hacer scroll, visible de forma sutil a través de los paneles glass.
- **Transiciones encadenadas de 2 fases**: salida direccional (`0.32s`) seguida de entrada fluida (`0.58s`) y píldora deslizante compartida en la barra lateral.
- Respeta siempre `prefers-reduced-motion: reduce`.

---

## 3. Tipografía
- **Titulares y marca**: `Plus Jakarta Sans` (pesos `600–800`, `tracking-tight`).
- **Interfaz y cuerpo**: `Inter` (fallback `Segoe UI`, `system-ui`, `sans-serif`).
- **Datos Técnicos** (hashes SHA-256, códigos normativos, IPs, licencias `URK1`, KPIs con `tabular-nums`): `JetBrains Mono` / `Consolas` / `monospace`.

---

## 4. Activos Vectoriales Incluidos (`branding/` y `frontend/public/brand/`)

| Archivo | Uso |
| --- | --- |
| [`branding/urraka-shield.svg`](../branding/urraka-shield.svg) | Escudo transparente recortado (sin fondo negro cuadrado): usado en la barra lateral de la app, login y correos HTML corporativos |
| [`branding/urraka-logo.svg`](../branding/urraka-logo.svg) | Emblema principal 512×512 en contenedor oscuro para iconos, tienda y materiales de presentación |
| [`branding/urraka-wordmark.svg`](../branding/urraka-wordmark.svg) | Logotipo horizontal oficial con subtítulo |
| [`branding/nerdix-avatar.svg`](../branding/nerdix-avatar.svg) | Icono oficial de **Nerdix**: gafas cuadradas reparadas en el puente |
| [`branding/urraka-banner.svg`](../branding/urraka-banner.svg) | Cabecera panorámica 1280×400 para GitHub README y portada de presentación |
| [`branding/urraka-favicon.svg`](../branding/urraka-favicon.svg) | Favicon optimizado para pestañas de navegador |

---

## 5. Correos Corporativos e Informes de Marca Blanca
- **Correos HTML (`backend/app/mailer.py`)**: todos los correos transaccionales (verificación, recuperación de contraseña y respuestas de tickets de soporte) utilizan `render_urraka_email_html` con cabecera degradada oscura, escudo `urraka-shield.svg`, distintivo de categoría, cajas de código/botón CTA, aviso de seguridad y pie RGPD.
- **Informes Personalizables (`Informes Finales`)**: cada organización puede subir su **propio logotipo** (PNG/JPG/WebP optimizado sin EXIF), elegir colores corporativos, tamaño/orientación, plantilla (*Ejecutivo*, *Corporativo*, *Técnico*), marca de agua diagonal (PDF y Word) y activar el **modo marca blanca** para emitir informes 100% con su propia identidad.
