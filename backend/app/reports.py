"""Compliance audit report generators: PDF (ReportLab), DOCX (python-docx), and Markdown.

Supports per-tenant corporate branding: custom logo, visual template (executive / corporate / technical),
page size (A4 / Letter), orientation (portrait / landscape), custom primary & accent colors,
diagonal watermark (text & opacity), confidentiality classification, custom header/footer, and section toggles.
"""

from __future__ import annotations

import base64
import io
import json
import re
from datetime import datetime, timezone
from typing import Any
from xml.sax.saxutils import escape

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import parse_xml
from docx.shared import Cm, Inches, Pt, RGBColor
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, letter, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai_assistant import draft_executive_summary
from app.models import AuditProject, Evidence, TenantStorageConfig
from app.routers.audits import compute_audit_stats
from app.storage import read_evidence_bytes

STATUS_LABELS = {
    "compliant": "Conforme",
    "partial": "Parcial",
    "non_compliant": "No conforme",
    "pending": "Pendiente",
    "not_applicable": "No aplica",
}

CRITICALITY_LABELS = {
    "critical": "Crítica",
    "high": "Alta",
    "medium": "Media",
    "low": "Baja",
}

HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

DEFAULT_REPORT_BRANDING: dict[str, Any] = {
    "company_logo_data": "",
    "report_template": "executive",  # executive | corporate | technical
    "page_size": "A4",  # A4 | LETTER
    "orientation": "portrait",  # portrait | landscape
    "primary_color": "#0f172a",
    "accent_color": "#0ea5e9",
    "watermark_enabled": False,
    "watermark_text": "CONFIDENCIAL",
    "watermark_opacity": 0.10,
    "confidentiality_label": "CONFIDENCIAL",
    "header_text": "",
    "footer_text": "",
    "show_urraka_branding": True,
    "include_cover_page": True,
    "include_executive_summary": True,
    "include_domain_breakdown": True,
    "include_evidence_images": True,
    "include_evidence_hashes": True,
    "include_massive_analyses": True,
}


def normalize_report_branding(raw: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validate and merge report branding options with safe defaults."""
    cfg = dict(DEFAULT_REPORT_BRANDING)
    if not isinstance(raw, dict):
        return cfg

    if isinstance(raw.get("company_logo_data"), str):
        logo = raw["company_logo_data"].strip()
        if logo == "" or logo.startswith("data:image/png;base64,") or logo.startswith("data:image/webp;base64,") or logo.startswith("data:image/jpeg;base64,"):
            cfg["company_logo_data"] = logo[:350_000]

    if raw.get("report_template") in {"executive", "corporate", "technical"}:
        cfg["report_template"] = raw["report_template"]

    if raw.get("page_size") in {"A4", "LETTER"}:
        cfg["page_size"] = raw["page_size"]

    if raw.get("orientation") in {"portrait", "landscape"}:
        cfg["orientation"] = raw["orientation"]

    for color_key in ("primary_color", "accent_color"):
        val = raw.get(color_key)
        if isinstance(val, str) and HEX_COLOR_RE.match(val.strip()):
            cfg[color_key] = val.strip().lower()

    for bool_key in (
        "watermark_enabled",
        "show_urraka_branding",
        "include_cover_page",
        "include_executive_summary",
        "include_domain_breakdown",
        "include_evidence_images",
        "include_evidence_hashes",
        "include_massive_analyses",
    ):
        if bool_key in raw and isinstance(raw[bool_key], bool):
            cfg[bool_key] = raw[bool_key]

    if isinstance(raw.get("watermark_text"), str):
        cfg["watermark_text"] = raw["watermark_text"].strip()[:48] or "CONFIDENCIAL"

    if "watermark_opacity" in raw:
        try:
            op = float(raw["watermark_opacity"])
            cfg["watermark_opacity"] = round(max(0.04, min(0.28, op)), 2)
        except (TypeError, ValueError):
            pass

    if isinstance(raw.get("confidentiality_label"), str):
        cfg["confidentiality_label"] = raw["confidentiality_label"].strip()[:40]

    if isinstance(raw.get("header_text"), str):
        cfg["header_text"] = raw["header_text"].strip()[:120]

    if isinstance(raw.get("footer_text"), str):
        cfg["footer_text"] = raw["footer_text"].strip()[:140]

    return cfg


def _hex_to_rgb_tuple(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _decode_logo_png_bytes(data_uri: str) -> tuple[bytes, int, int] | None:
    """Decode base64 data URI company logo into clean PNG bytes + pixel dimensions."""
    if not data_uri or "," not in data_uri:
        return None
    try:
        _, b64_part = data_uri.split(",", 1)
        raw = base64.b64decode(b64_part)
        with PILImage.open(io.BytesIO(raw)) as img:
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA")
            w, h = img.size
            if w <= 0 or h <= 0:
                return None
            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            return out.getvalue(), w, h
    except Exception:
        return None


def _safe_image_png_bytes(db: Session, ev: Evidence, max_width_px: int = 900) -> tuple[bytes, int, int] | None:
    """Safely re-encode image evidence via Pillow as PNG for clean PDF/DOCX embedding."""
    if ev.file_kind != "image" or ev.storage_backend in {"local_agent", "browser_local"}:
        return None
    try:
        tenant_cfg = db.scalar(
            select(TenantStorageConfig).where(TenantStorageConfig.tenant_id == ev.audit_control.audit.tenant_id)
        )
        raw = read_evidence_bytes(db, ev, tenant_storage_cfg=tenant_cfg)
        with PILImage.open(io.BytesIO(raw)) as img:
            img = img.convert("RGB")
            w, h = img.size
            if w > max_width_px:
                ratio = max_width_px / float(w)
                w, h = max_width_px, max(1, int(h * ratio))
                img = img.resize((w, h), PILImage.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="PNG", optimize=True)
            return out.getvalue(), w, h
    except Exception:
        return None


def _frameworks_label(audit: AuditProject) -> str:
    codes = [c.strip() for c in (audit.framework_codes_csv or "").split(",") if c.strip()]
    if len(codes) > 1:
        return " + ".join(codes)
    return f"{audit.framework.name} ({audit.framework.version})"


def generate_markdown_report(audit: AuditProject, branding: dict[str, Any] | None = None) -> str:
    cfg = normalize_report_branding(branding)
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    fw_label = _frameworks_label(audit)

    lines: list[str] = []
    if cfg["confidentiality_label"]:
        lines.append(f"> **Clasificación:** {cfg['confidentiality_label']}")
    if cfg["watermark_enabled"] and cfg["watermark_text"]:
        lines.append(f"> **Marca de documento:** {cfg['watermark_text']}")
    if cfg["header_text"]:
        lines.append(f"> {cfg['header_text']}")
    if lines:
        lines.append("")

    lines.extend(
        [
            f"# Informe de Cumplimiento Normativo — {audit.name}",
            "",
            f"- **Organización:** {audit.organization}",
            f"- **Normativa:** {fw_label}",
            f"- **Auditor principal:** {audit.auditor_lead or 'No especificado'}",
            f"- **Alcance:** {audit.scope or 'General'}",
            f"- **Fecha de emisión:** {generated_at}",
            f"- **Estilo de informe:** {cfg['report_template']}",
            "",
        ]
    )

    sec_num = 1
    if cfg["include_executive_summary"]:
        lines.extend([f"## {sec_num}. Resumen Ejecutivo", "", summary, ""])
        sec_num += 1

    lines.extend(
        [
            f"## {sec_num}. Indicadores de Cumplimiento",
            "",
            "| Indicador | Valor |",
            "| --- | --- |",
            f"| Índice de cumplimiento | **{stats.compliance_rate}%** |",
            f"| Madurez media | **{stats.avg_maturity} / 5** |",
            f"| Controles totales | {stats.total_controls} |",
            f"| Conformes | {stats.compliant} |",
            f"| Cumplimiento parcial | {stats.partial} |",
            f"| No conformes | {stats.non_compliant} |",
            f"| Pendientes | {stats.pending} |",
            f"| Evidencias verificadas | {stats.evidence_count} |",
            "",
        ]
    )
    sec_num += 1

    if cfg["include_domain_breakdown"]:
        lines.extend(
            [
                f"## {sec_num}. Cumplimiento por Dominio",
                "",
                "| Dominio | Total | Conformes | Parciales | No conformes | Cumplimiento |",
                "| --- | ---: | ---: | ---: | ---: | ---: |",
            ]
        )
        for dom in stats.by_domain:
            lines.append(
                f"| {dom.domain} | {dom.total} | {dom.compliant} | {dom.partial} | {dom.non_compliant} | {dom.compliance_rate}% |"
            )
        lines.append("")
        sec_num += 1

    lines.extend([f"## {sec_num}. Detalle de Controles y Evidencias", ""])
    sec_num += 1
    for ctrl in audit.controls:
        st = STATUS_LABELS.get(ctrl.status, ctrl.status)
        crit = CRITICALITY_LABELS.get(ctrl.criticality, ctrl.criticality)
        fw_tag = f"[{ctrl.framework_code}] " if ctrl.framework_code else ""
        lines.extend(
            [
                f"### {fw_tag}{ctrl.code} — {ctrl.title}",
                f"- **Dominio:** {ctrl.domain} | **Criticidad:** {crit} | **Estado:** {st} | **Madurez:** {ctrl.maturity_level}/5",
                f"- **Responsable:** {ctrl.responsible or 'Sin asignar'}",
                f"- **Hallazgos:** {ctrl.findings or 'Sin hallazgos registrados.'}",
                f"- **Recomendaciones:** {ctrl.recommendations or 'Sin recomendaciones adicionales.'}",
            ]
        )
        if ctrl.field_notes:
            lines.append(f"- **Notas de campo:** {ctrl.field_notes}")
        if ctrl.evidences:
            lines.append("- **Evidencias adjuntas:**")
            for ev in ctrl.evidences:
                hash_suffix = f" — SHA-256: `{ev.sha256_hash}`" if cfg["include_evidence_hashes"] else ""
                lines.append(
                    f"  - `{ev.original_filename}` ({ev.file_kind}, {ev.size_bytes} B, origen: {ev.source}){hash_suffix}"
                )
        lines.append("")

    if cfg["include_massive_analyses"] and audit.document_analyses:
        lines.extend([f"## {sec_num}. Análisis IA de Documentos Masivos / Volcados Técnicos", ""])
        for an in audit.document_analyses:
            lines.extend(
                [
                    f"### {an.original_filename}",
                    f"- **Volumen escaneado:** {an.units_scanned:,} / {an.total_units:,} {an.unit_label} ({an.size_bytes:,} B)",
                    f"- **Hallazgos relevantes extraídos:** {an.relevant_hits_count:,} | **PII/Secretos redactados:** {an.pii_redacted_count:,}",
                    f"- **Integridad SHA-256:** `{an.sha256_hash}` | **Motor IA:** `{an.provider_used}`",
                    "",
                    an.ai_summary,
                    "",
                ]
            )
            findings = json.loads(an.extracted_findings_json or "[]")
            if findings:
                lines.append("| Severidad | Ubicación | Categoría | Extracto anonimizado |")
                lines.append("| --- | --- | --- | --- |")
                for f in findings[:12]:
                    snip = str(f.get("snippet", "")).replace("|", "\\|").replace("\n", " ")[:140]
                    lines.append(
                        f"| {f.get('severity', '').upper()} | {f.get('location', '')} | {f.get('category', '')} | {snip} |"
                    )
                lines.append("")

    footer_parts: list[str] = []
    if cfg["footer_text"]:
        footer_parts.append(cfg["footer_text"])
    if cfg["show_urraka_branding"]:
        footer_parts.append("Generado con Urraka")
    if footer_parts:
        lines.extend(["---", "", f"*{' · '.join(footer_parts)}*"])

    return "\n".join(lines)


def generate_pdf_report(
    db: Session,
    audit: AuditProject,
    branding: dict[str, Any] | None = None,
) -> bytes:
    """Build a customized executive, corporate, or technical PDF report with logo, watermark & running header/footer."""
    cfg = normalize_report_branding(branding)
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M UTC")
    fw_label = _frameworks_label(audit)
    template = cfg["report_template"]

    base_size = letter if cfg["page_size"] == "LETTER" else A4
    page_size = landscape(base_size) if cfg["orientation"] == "landscape" else base_size
    page_w, page_h = page_size

    margin_x = 1.6 * cm if template == "technical" else 1.8 * cm
    margin_top = 2.1 * cm
    margin_bottom = 1.9 * cm

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=page_size,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=margin_top,
        bottomMargin=margin_bottom,
        title=f"Informe {audit.name}",
        author=audit.auditor_lead or audit.organization or "Urraka",
    )
    usable_w = page_w - (margin_x * 2)

    primary = colors.HexColor(cfg["primary_color"])
    accent = colors.HexColor(cfg["accent_color"])
    slate = colors.HexColor("#475569")
    muted = colors.HexColor("#64748b")
    light_bg = colors.HexColor("#f1f5f9")
    border_col = colors.HexColor("#cbd5e1")

    styles = getSampleStyleSheet()
    title_size = 24 if cfg["include_cover_page"] and template != "technical" else 18
    body_size = 8.8 if template == "technical" else 9.5
    body_lead = 12.2 if template == "technical" else 13.5

    title_style = ParagraphStyle(
        "NGTitle",
        parent=styles["Title"],
        fontName="Helvetica-Bold",
        fontSize=title_size,
        leading=title_size + 5,
        textColor=primary,
        alignment=0,
        spaceAfter=8,
    )
    eyebrow_style = ParagraphStyle(
        "NGEyebrow",
        parent=styles["Normal"],
        fontName="Helvetica-Bold",
        fontSize=9,
        textColor=accent,
        spaceAfter=6,
    )
    subtitle_style = ParagraphStyle(
        "NGSub",
        parent=styles["Normal"],
        fontSize=10.5,
        leading=14.5,
        textColor=slate,
        spaceAfter=14,
    )
    h1_style = ParagraphStyle(
        "NGH1",
        parent=styles["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=13 if template == "technical" else 14,
        textColor=primary,
        spaceBefore=12,
        spaceAfter=6,
    )
    h2_style = ParagraphStyle(
        "NGH2",
        parent=styles["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=10.5,
        textColor=accent,
        spaceBefore=9,
        spaceAfter=3,
    )
    body_style = ParagraphStyle(
        "NGBody",
        parent=styles["Normal"],
        fontSize=body_size,
        leading=body_lead,
        textColor=colors.HexColor("#1e293b"),
        spaceAfter=4.5,
    )
    mono_style = ParagraphStyle(
        "NGMono",
        parent=styles["Normal"],
        fontName="Courier",
        fontSize=7.4,
        leading=10,
        textColor=slate,
    )

    logo_info = _decode_logo_png_bytes(cfg["company_logo_data"])

    def _make_logo_flowable(max_w_cm: float = 4.6, max_h_cm: float = 2.0) -> RLImage | None:
        if not logo_info:
            return None
        png_bytes, lw, lh = logo_info
        ratio = lw / float(lh)
        target_w = max_w_cm * cm
        target_h = target_w / ratio
        if target_h > max_h_cm * cm:
            target_h = max_h_cm * cm
            target_w = target_h * ratio
        img = RLImage(io.BytesIO(png_bytes), width=target_w, height=target_h)
        img.hAlign = "LEFT"
        return img

    # Canvas callback: diagonal watermark + running header/footer + decorative template stripe
    header_label = cfg["header_text"] or f"{audit.organization} · {audit.name}"
    footer_parts: list[str] = []
    if cfg["footer_text"]:
        footer_parts.append(cfg["footer_text"])
    else:
        footer_parts.append(audit.organization)
    if cfg["show_urraka_branding"]:
        footer_parts.append("Generado con Urraka")
    footer_left = " · ".join(p for p in footer_parts if p)

    def _draw_chrome(canvas_obj, _doc, *, is_first: bool):
        canvas_obj.saveState()

        # Decorative stripe on cover page
        if is_first and cfg["include_cover_page"]:
            if template == "corporate":
                # Left vertical corporate accent bar
                canvas_obj.setFillColor(primary)
                canvas_obj.rect(0, 0, 0.55 * cm, page_h, stroke=0, fill=1)
                canvas_obj.setFillColor(accent)
                canvas_obj.rect(0.55 * cm, 0, 0.14 * cm, page_h, stroke=0, fill=1)
            elif template == "executive":
                # Top executive accent ribbon
                canvas_obj.setFillColor(primary)
                canvas_obj.rect(0, page_h - 0.55 * cm, page_w, 0.55 * cm, stroke=0, fill=1)
                canvas_obj.setFillColor(accent)
                canvas_obj.rect(0, page_h - 0.70 * cm, page_w, 0.15 * cm, stroke=0, fill=1)

        # Diagonal Watermark on every page if enabled
        if cfg["watermark_enabled"] and cfg["watermark_text"]:
            canvas_obj.saveState()
            wm_text = cfg["watermark_text"].upper()
            wm_size = 54 if len(wm_text) <= 14 else (42 if len(wm_text) <= 24 else 30)
            canvas_obj.setFillColor(primary)
            try:
                canvas_obj.setFillAlpha(cfg["watermark_opacity"])
            except Exception:
                canvas_obj.setFillColor(colors.Color(0.75, 0.78, 0.82))
            canvas_obj.translate(page_w / 2.0, page_h / 2.0)
            canvas_obj.rotate(38)
            canvas_obj.setFont("Helvetica-Bold", wm_size)
            canvas_obj.drawCentredString(0, 0, wm_text)
            canvas_obj.restoreState()

        # Running Header (skipped on dedicated cover page unless technical compact mode)
        if not (is_first and cfg["include_cover_page"] and template != "technical"):
            canvas_obj.setStrokeColor(border_col)
            canvas_obj.setLineWidth(0.5)
            canvas_obj.line(margin_x, page_h - 1.35 * cm, page_w - margin_x, page_h - 1.35 * cm)
            canvas_obj.setFont("Helvetica", 8)
            canvas_obj.setFillColor(muted)
            canvas_obj.drawString(margin_x, page_h - 1.15 * cm, header_label[:95])
            if cfg["confidentiality_label"]:
                canvas_obj.setFont("Helvetica-Bold", 7.5)
                canvas_obj.setFillColor(accent)
                canvas_obj.drawRightString(page_w - margin_x, page_h - 1.15 * cm, cfg["confidentiality_label"].upper())

        # Running Footer
        canvas_obj.setStrokeColor(border_col)
        canvas_obj.setLineWidth(0.5)
        canvas_obj.line(margin_x, 1.35 * cm, page_w - margin_x, 1.35 * cm)
        canvas_obj.setFont("Helvetica", 7.5)
        canvas_obj.setFillColor(muted)
        canvas_obj.drawString(margin_x, 0.92 * cm, footer_left[:100])
        canvas_obj.drawRightString(page_w - margin_x, 0.92 * cm, f"Página {canvas_obj.getPageNumber()}")

        canvas_obj.restoreState()

    story: list = []

    # ---- COVER / HEADER BLOCK ----
    logo_img = _make_logo_flowable(max_w_cm=5.2 if cfg["include_cover_page"] else 3.8, max_h_cm=2.2 if cfg["include_cover_page"] else 1.4)
    if logo_img:
        story.append(logo_img)
        story.append(Spacer(1, 10))

    eyebrow_parts = []
    if cfg["show_urraka_branding"]:
        eyebrow_parts.append("URRAKA · INFORME DE CUMPLIMIENTO Y AUDITORÍA")
    else:
        eyebrow_parts.append(f"{audit.organization.upper()} · INFORME DE CUMPLIMIENTO Y AUDITORÍA")
    if cfg["confidentiality_label"]:
        eyebrow_parts.append(cfg["confidentiality_label"].upper())
    story.append(Paragraph(escape("  |  ".join(eyebrow_parts)), eyebrow_style))
    story.append(Paragraph(escape(audit.name), title_style))
    if cfg["header_text"]:
        story.append(Paragraph(escape(cfg["header_text"]), subtitle_style))
    story.append(HRFlowable(width="100%", thickness=1.2, color=accent, spaceBefore=2, spaceAfter=12))

    # Metadata grid dynamically sized to usable_w
    meta_widths = [usable_w * 0.18, usable_w * 0.32, usable_w * 0.18, usable_w * 0.32]
    meta_table = Table(
        [
            ["Organización", Paragraph(escape(audit.organization), body_style), "Normativa", Paragraph(escape(fw_label), body_style)],
            ["Auditor principal", Paragraph(escape(audit.auditor_lead or "No especificado"), body_style), "Fecha de emisión", generated_at],
            ["Alcance", Paragraph(escape(audit.scope or "Sistemas de información corporativos"), body_style), "Clasificación", cfg["confidentiality_label"] or "Interno"],
        ],
        colWidths=meta_widths,
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), light_bg),
                ("BACKGROUND", (2, 0), (2, -1), light_bg),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("TEXTCOLOR", (0, 0), (0, -1), primary),
                ("TEXTCOLOR", (2, 0), (2, -1), primary),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, border_col),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 14))

    # Cover KPI Strip
    kpi_col = usable_w / 6.0
    kpi_table = Table(
        [
            ["Cumplimiento", "Madurez media", "Conformes", "Parciales", "No conformes", "Evidencias"],
            [
                f"{stats.compliance_rate}%",
                f"{stats.avg_maturity}/5",
                str(stats.compliant),
                str(stats.partial),
                str(stats.non_compliant),
                str(stats.evidence_count),
            ],
        ],
        colWidths=[kpi_col] * 6,
    )
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), primary),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("TEXTCOLOR", (0, 1), (0, 1), accent),
                ("FONTSIZE", (0, 0), (-1, 0), 8.3),
                ("FONTSIZE", (0, 1), (-1, 1), 11.5),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("GRID", (0, 0), (-1, -1), 0.4, border_col),
                ("BACKGROUND", (0, 1), (-1, 1), light_bg),
                ("PADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(kpi_table)

    if cfg["include_cover_page"] and template != "technical":
        story.append(Spacer(1, 18))
        story.append(
            Paragraph(
                escape(
                    f"Este documento recoge los resultados de la auditoría «{audit.name}» ejecutada para "
                    f"{audit.organization} bajo {fw_label}, incluyendo el diagnóstico de cumplimiento, "
                    f"evaluación de controles y evidencias verificadas."
                ),
                subtitle_style,
            )
        )
        story.append(PageBreak())
    else:
        story.append(Spacer(1, 10))

    sec_num = 1

    # Executive Summary
    if cfg["include_executive_summary"]:
        story.append(Paragraph(f"{sec_num}. Resumen Ejecutivo", h1_style))
        sec_num += 1
        for para in summary.split("\n\n"):
            if para.strip():
                story.append(Paragraph(escape(para.strip()).replace("\n", "<br/>"), body_style))
        story.append(Spacer(1, 8))

    # Domain breakdown
    if cfg["include_domain_breakdown"]:
        story.append(Paragraph(f"{sec_num}. Desglose por Dominio Normativo", h1_style))
        sec_num += 1
        dom_rows = [["Dominio", "Total", "Conformes", "Parciales", "No conf.", "% Cumpl."]]
        for dom in stats.by_domain:
            dom_rows.append(
                [
                    Paragraph(escape(dom.domain), body_style),
                    str(dom.total),
                    str(dom.compliant),
                    str(dom.partial),
                    str(dom.non_compliant),
                    f"{dom.compliance_rate}%",
                ]
            )
        dom_widths = [usable_w * 0.44, usable_w * 0.10, usable_w * 0.12, usable_w * 0.11, usable_w * 0.11, usable_w * 0.12]
        dom_table = Table(dom_rows, colWidths=dom_widths)
        dom_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), primary),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8.3),
                    ("ALIGN", (1, 0), (-1, -1), "CENTER"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
                    ("GRID", (0, 0), (-1, -1), 0.4, border_col),
                    ("PADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        story.append(dom_table)
        story.append(PageBreak())

    # Detailed controls + embedded evidence images
    story.append(Paragraph(f"{sec_num}. Evaluación Detallada de Controles y Evidencias", h1_style))
    sec_num += 1
    for ctrl in audit.controls:
        st_label = STATUS_LABELS.get(ctrl.status, ctrl.status)
        crit_label = CRITICALITY_LABELS.get(ctrl.criticality, ctrl.criticality)
        fw_prefix = f"[{ctrl.framework_code}] " if ctrl.framework_code else ""
        story.append(Paragraph(escape(f"{fw_prefix}{ctrl.code} — {ctrl.title}"), h2_style))
        story.append(
            Paragraph(
                escape(
                    f"Dominio: {ctrl.domain} | Estado: {st_label} | Madurez: {ctrl.maturity_level}/5 | "
                    f"Criticidad: {crit_label} | Responsable: {ctrl.responsible or 'Sin asignar'}"
                ),
                body_style,
            )
        )
        story.append(
            Paragraph(f"<b>Hallazgos:</b> {escape(ctrl.findings or 'Sin hallazgos registrados.')}", body_style)
        )
        story.append(
            Paragraph(
                f"<b>Recomendaciones:</b> {escape(ctrl.recommendations or 'Sin recomendaciones adicionales.')}",
                body_style,
            )
        )
        if ctrl.field_notes:
            story.append(Paragraph(f"<b>Notas de campo:</b> {escape(ctrl.field_notes)}", body_style))

        if ctrl.evidences:
            ev_title = "Evidencias adjuntas (Cadena de Custodia SHA-256):" if cfg["include_evidence_hashes"] else "Evidencias adjuntas:"
            story.append(Paragraph(f"<b>{ev_title}</b>", body_style))
            for ev in ctrl.evidences:
                story.append(
                    Paragraph(
                        escape(
                            f"• {ev.title or ev.original_filename} [{ev.original_filename}, "
                            f"{ev.size_bytes} B, origen={ev.source}]"
                        ),
                        body_style,
                    )
                )
                if cfg["include_evidence_hashes"]:
                    story.append(Paragraph(f"SHA-256: {ev.sha256_hash}", mono_style))
                if ev.notes:
                    story.append(Paragraph(f"Nota evidencia: {escape(ev.notes)}", body_style))

                if cfg["include_evidence_images"] and ev.file_kind == "image":
                    img_info = _safe_image_png_bytes(db, ev)
                    if img_info:
                        png_bytes, w, h = img_info
                        target_w = min(usable_w * 0.78, w * 0.0264 * cm)
                        target_h = target_w * (h / float(w))
                        max_img_h = 7.5 * cm if cfg["orientation"] == "landscape" else 9.0 * cm
                        if target_h > max_img_h:
                            target_h = max_img_h
                            target_w = target_h * (w / float(h))
                        story.append(Spacer(1, 4))
                        story.append(RLImage(io.BytesIO(png_bytes), width=target_w, height=target_h))
                        story.append(Spacer(1, 6))
        story.append(Spacer(1, 5))

    if cfg["include_massive_analyses"] and audit.document_analyses:
        story.append(PageBreak())
        story.append(Paragraph(f"{sec_num}. Análisis IA de Documentos Masivos / Volcados Técnicos", h1_style))
        for an in audit.document_analyses:
            story.append(Paragraph(escape(an.original_filename), h2_style))
            story.append(
                Paragraph(
                    escape(
                        f"Escaneado: {an.units_scanned:,}/{an.total_units:,} {an.unit_label} | "
                        f"Hallazgos relevantes: {an.relevant_hits_count:,} | PII redactados: {an.pii_redacted_count:,} | "
                        f"Motor: {an.provider_used}"
                    ),
                    body_style,
                )
            )
            if cfg["include_evidence_hashes"]:
                story.append(Paragraph(f"SHA-256 origen: {an.sha256_hash}", mono_style))
            for para in (an.ai_summary or "").split("\n\n"):
                if para.strip():
                    story.append(Paragraph(escape(para.strip()).replace("\n", "<br/>"), body_style))
            findings = json.loads(an.extracted_findings_json or "[]")
            if findings:
                f_rows = [["Sev.", "Ubicación", "Categoría", "Extracto anonimizado"]]
                for f in findings[:12]:
                    f_rows.append(
                        [
                            str(f.get("severity", "")).upper(),
                            str(f.get("location", "")),
                            Paragraph(escape(str(f.get("category", ""))), body_style),
                            Paragraph(escape(str(f.get("snippet", ""))[:160]), body_style),
                        ]
                    )
                f_widths = [usable_w * 0.10, usable_w * 0.16, usable_w * 0.24, usable_w * 0.50]
                ft = Table(f_rows, colWidths=f_widths)
                ft.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), primary),
                            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                            ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
                            ("GRID", (0, 0), (-1, -1), 0.35, border_col),
                            ("PADDING", (0, 0), (-1, -1), 4),
                        ]
                    )
                )
                story.append(Spacer(1, 4))
                story.append(ft)
                story.append(Spacer(1, 10))

    doc.build(
        story,
        onFirstPage=lambda c, d: _draw_chrome(c, d, is_first=True),
        onLaterPages=lambda c, d: _draw_chrome(c, d, is_first=False),
    )
    return buf.getvalue()


def _attach_docx_watermark(header_paragraph, watermark_text: str, hex_color: str, opacity: float) -> None:
    """Insert a genuine Word VML diagonal text watermark into a section header paragraph."""
    safe_text = escape(watermark_text.upper())
    # Blend watermark color lightly according to opacity so Word displays it softly behind text
    r, g, b = _hex_to_rgb_tuple(hex_color)
    blend = max(0.72, min(0.92, 1.0 - opacity))
    wr = int(r * (1 - blend) + 255 * blend)
    wg = int(g * (1 - blend) + 255 * blend)
    wb = int(b * (1 - blend) + 255 * blend)
    wm_hex = f"#{wr:02x}{wg:02x}{wb:02x}"

    vml_xml = f"""
    <w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
         xmlns:v="urn:schemas-microsoft-com:vml"
         xmlns:o="urn:schemas-microsoft-com:office:office">
      <w:rPr><w:noProof/></w:rPr>
      <w:pict>
        <v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800"
                     path="m@7,l@8,m@5,21600l@6,21600e">
          <v:formulas>
            <v:f eqn="sum #0 0 10800"/>
            <v:f eqn="prod #0 2 1"/>
            <v:f eqn="sum 21600 0 @1"/>
            <v:f eqn="sum 0 0 @2"/>
            <v:f eqn="sum 21600 0 @3"/>
            <v:f eqn="if @0 @3 0"/>
            <v:f eqn="if @0 21600 @1"/>
            <v:f eqn="if @0 0 @2"/>
            <v:f eqn="if @0 @4 21600"/>
            <v:f eqn="mid @5 @6"/>
            <v:f eqn="mid @8 @5"/>
            <v:f eqn="mid @7 @8"/>
            <v:f eqn="mid @6 @7"/>
            <v:f eqn="sum @6 0 @5"/>
          </v:formulas>
          <v:path textpathok="t" o:connecttype="custom"
                  o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800"
                  o:connectangles="270,180,90,0"/>
          <v:textpath on="t" fitshape="t"/>
          <v:handles>
            <v:h position="#0,bottomRight" xrange="6629,14971"/>
          </v:handles>
          <o:lock v:ext="edit" text="t" shapetype="t"/>
        </v:shapetype>
        <v:shape id="UrrakaWatermark" o:spid="_x0000_s2049" type="#_x0000_t136"
                 style="position:absolute;margin-left:0;margin-top:0;width:460pt;height:110pt;rotation:315;z-index:-251654144;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin"
                 fillcolor="{wm_hex}" stroked="f">
          <v:fill opacity="{opacity:.2f}"/>
          <v:textpath style="font-family:Calibri,Arial;font-size:1pt" string="{safe_text}"/>
        </v:shape>
      </w:pict>
    </w:r>
    """
    header_paragraph._p.append(parse_xml(vml_xml))


def generate_docx_report(
    db: Session,
    audit: AuditProject,
    branding: dict[str, Any] | None = None,
) -> bytes:
    """Build an editable Microsoft Word (.docx) compliance report with company logo, colors & diagonal watermark."""
    cfg = normalize_report_branding(branding)
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M UTC")
    fw_label = _frameworks_label(audit)

    primary_rgb = RGBColor(*_hex_to_rgb_tuple(cfg["primary_color"]))
    accent_rgb = RGBColor(*_hex_to_rgb_tuple(cfg["accent_color"]))

    document = Document()
    section = document.sections[0]
    if cfg["page_size"] == "LETTER":
        w_val, h_val = Inches(8.5), Inches(11.0)
    else:
        w_val, h_val = Cm(21.0), Cm(29.7)

    if cfg["orientation"] == "landscape":
        section.orientation = WD_ORIENT.LANDSCAPE
        section.page_width = h_val
        section.page_height = w_val
    else:
        section.orientation = WD_ORIENT.PORTRAIT
        section.page_width = w_val
        section.page_height = h_val

    # Running Header & optional VML diagonal watermark
    header_p = section.header.paragraphs[0]
    header_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    header_parts = [cfg["header_text"] or f"{audit.organization} · {audit.name}"]
    if cfg["confidentiality_label"]:
        header_parts.append(cfg["confidentiality_label"].upper())
    h_run = header_p.add_run("  |  ".join(header_parts))
    h_run.font.size = Pt(8)
    h_run.font.color.rgb = RGBColor(100, 116, 139)

    if cfg["watermark_enabled"] and cfg["watermark_text"]:
        try:
            _attach_docx_watermark(header_p, cfg["watermark_text"], cfg["primary_color"], cfg["watermark_opacity"])
        except Exception:
            pass

    # Running Footer
    footer_p = section.footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    footer_parts = [cfg["footer_text"] or audit.organization]
    if cfg["show_urraka_branding"]:
        footer_parts.append("Generado con Urraka")
    f_run = footer_p.add_run(" · ".join(p for p in footer_parts if p))
    f_run.font.size = Pt(8)
    f_run.font.color.rgb = RGBColor(100, 116, 139)

    # Company Logo at top of report
    logo_info = _decode_logo_png_bytes(cfg["company_logo_data"])
    if logo_info:
        png_bytes, lw, lh = logo_info
        target_w_in = min(2.2, max(1.0, (lw / float(lh)) * 0.85))
        document.add_picture(io.BytesIO(png_bytes), width=Inches(target_w_in))

    eyebrow = document.add_paragraph()
    eb_text = "URRAKA · INFORME DE CUMPLIMIENTO" if cfg["show_urraka_branding"] else f"{audit.organization.upper()} · INFORME DE CUMPLIMIENTO"
    if cfg["confidentiality_label"]:
        eb_text += f"  |  {cfg['confidentiality_label'].upper()}"
    eb_run = eyebrow.add_run(eb_text)
    eb_run.bold = True
    eb_run.font.size = Pt(9)
    eb_run.font.color.rgb = accent_rgb

    title = document.add_heading(f"Informe de Cumplimiento — {audit.name}", level=0)
    for run in title.runs:
        run.font.color.rgb = primary_rgb

    p_meta = document.add_paragraph()
    p_meta.add_run("Organización: ").bold = True
    p_meta.add_run(f"{audit.organization}\n")
    p_meta.add_run("Normativa: ").bold = True
    p_meta.add_run(f"{fw_label}\n")
    p_meta.add_run("Auditor principal: ").bold = True
    p_meta.add_run(f"{audit.auditor_lead or 'No especificado'}\n")
    p_meta.add_run("Alcance: ").bold = True
    p_meta.add_run(f"{audit.scope or 'General'}\n")
    p_meta.add_run("Fecha de emisión: ").bold = True
    p_meta.add_run(generated_at)

    if cfg["include_cover_page"] and cfg["report_template"] != "technical":
        document.add_page_break()

    sec_num = 1
    if cfg["include_executive_summary"]:
        h_exec = document.add_heading(f"{sec_num}. Resumen Ejecutivo", level=1)
        for run in h_exec.runs:
            run.font.color.rgb = primary_rgb
        sec_num += 1
        for para in summary.split("\n\n"):
            if para.strip():
                document.add_paragraph(para.strip())

    h_kpi = document.add_heading(f"{sec_num}. Indicadores de Cumplimiento", level=1)
    for run in h_kpi.runs:
        run.font.color.rgb = primary_rgb
    sec_num += 1

    kpi = document.add_table(rows=2, cols=6)
    kpi.style = "Light Grid Accent 1"
    headers = ["Cumplimiento", "Madurez", "Conformes", "Parciales", "No conformes", "Evidencias"]
    values = [
        f"{stats.compliance_rate}%",
        f"{stats.avg_maturity}/5",
        str(stats.compliant),
        str(stats.partial),
        str(stats.non_compliant),
        str(stats.evidence_count),
    ]
    for idx, text in enumerate(headers):
        kpi.rows[0].cells[idx].text = text
        kpi.rows[1].cells[idx].text = values[idx]

    if cfg["include_domain_breakdown"]:
        h_dom = document.add_heading(f"{sec_num}. Desglose por Dominio", level=1)
        for run in h_dom.runs:
            run.font.color.rgb = primary_rgb
        sec_num += 1
        dom_table = document.add_table(rows=1, cols=6)
        dom_table.style = "Light Grid Accent 1"
        for idx, label in enumerate(["Dominio", "Total", "Conformes", "Parciales", "No conf.", "% Cumpl."]):
            dom_table.rows[0].cells[idx].text = label
        for dom in stats.by_domain:
            row = dom_table.add_row().cells
            row[0].text = dom.domain
            row[1].text = str(dom.total)
            row[2].text = str(dom.compliant)
            row[3].text = str(dom.partial)
            row[4].text = str(dom.non_compliant)
            row[5].text = f"{dom.compliance_rate}%"

    document.add_page_break()
    h_ctrl = document.add_heading(f"{sec_num}. Detalle de Controles y Cadena de Custodia", level=1)
    for run in h_ctrl.runs:
        run.font.color.rgb = primary_rgb
    sec_num += 1

    for ctrl in audit.controls:
        fw_prefix = f"[{ctrl.framework_code}] " if ctrl.framework_code else ""
        h2 = document.add_heading(f"{fw_prefix}{ctrl.code} — {ctrl.title}", level=2)
        for run in h2.runs:
            run.font.color.rgb = accent_rgb
        meta_p = document.add_paragraph()
        meta_p.add_run(
            f"Dominio: {ctrl.domain} | Estado: {STATUS_LABELS.get(ctrl.status, ctrl.status)} | "
            f"Madurez: {ctrl.maturity_level}/5 | Criticidad: {CRITICALITY_LABELS.get(ctrl.criticality, ctrl.criticality)}"
        ).italic = True

        p_find = document.add_paragraph()
        p_find.add_run("Hallazgos: ").bold = True
        p_find.add_run(ctrl.findings or "Sin hallazgos registrados.")

        p_rec = document.add_paragraph()
        p_rec.add_run("Recomendaciones: ").bold = True
        p_rec.add_run(ctrl.recommendations or "Sin recomendaciones adicionales.")

        if ctrl.field_notes:
            p_notes = document.add_paragraph()
            p_notes.add_run("Notas de campo: ").bold = True
            p_notes.add_run(ctrl.field_notes)

        if ctrl.evidences:
            document.add_paragraph(
                "Evidencias adjuntas (SHA-256):" if cfg["include_evidence_hashes"] else "Evidencias adjuntas:",
                style="List Bullet",
            )
            for ev in ctrl.evidences:
                ep = document.add_paragraph(style="List Bullet")
                ep.add_run(f"{ev.title or ev.original_filename} ({ev.original_filename}, origen={ev.source})").bold = True
                if cfg["include_evidence_hashes"]:
                    ep.add_run("\n")
                    hash_run = ep.add_run(f"SHA-256: {ev.sha256_hash}")
                    hash_run.font.size = Pt(8)
                if ev.notes:
                    ep.add_run(f"\nNota: {ev.notes}")

                if cfg["include_evidence_images"] and ev.file_kind == "image":
                    img_info = _safe_image_png_bytes(db, ev)
                    if img_info:
                        png_bytes, _, _ = img_info
                        img_width = Inches(5.8) if cfg["orientation"] == "landscape" else Inches(4.8)
                        document.add_picture(io.BytesIO(png_bytes), width=img_width)

    if cfg["include_massive_analyses"] and audit.document_analyses:
        document.add_page_break()
        h_an = document.add_heading(f"{sec_num}. Análisis IA de Documentos Masivos / Volcados Técnicos", level=1)
        for run in h_an.runs:
            run.font.color.rgb = primary_rgb
        for an in audit.document_analyses:
            h2 = document.add_heading(an.original_filename, level=2)
            for run in h2.runs:
                run.font.color.rgb = accent_rgb
            p_info = document.add_paragraph()
            hash_part = f" | SHA-256: {an.sha256_hash}" if cfg["include_evidence_hashes"] else ""
            p_info.add_run(
                f"Volumen: {an.units_scanned:,}/{an.total_units:,} {an.unit_label} | "
                f"Hallazgos relevantes: {an.relevant_hits_count:,} | PII redactados: {an.pii_redacted_count:,}{hash_part}"
            ).italic = True
            for para in (an.ai_summary or "").split("\n\n"):
                if para.strip():
                    document.add_paragraph(para.strip())
            findings = json.loads(an.extracted_findings_json or "[]")
            if findings:
                ft = document.add_table(rows=1, cols=4)
                ft.style = "Light Grid Accent 1"
                for idx, lbl in enumerate(["Severidad", "Ubicación", "Categoría", "Extracto anonimizado"]):
                    ft.rows[0].cells[idx].text = lbl
                for f in findings[:12]:
                    row = ft.add_row().cells
                    row[0].text = str(f.get("severity", "")).upper()
                    row[1].text = str(f.get("location", ""))
                    row[2].text = str(f.get("category", ""))
                    row[3].text = str(f.get("snippet", ""))[:180]

    out = io.BytesIO()
    document.save(out)
    return out.getvalue()
