"""Compliance audit report generators: PDF (ReportLab), DOCX (python-docx), and Markdown."""

from __future__ import annotations

import io
import json
from datetime import datetime, timezone
from xml.sax.saxutils import escape

from docx import Document
from docx.shared import Inches, Pt, RGBColor
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    Image as RLImage,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy.orm import Session

from app.ai_assistant import draft_executive_summary
from app.models import AuditProject, Evidence, TenantStorageConfig
from app.routers.audits import compute_audit_stats
from app.storage import read_evidence_bytes
from sqlalchemy import select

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


def generate_markdown_report(audit: AuditProject) -> str:
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    lines: list[str] = [
        f"# Informe de Cumplimiento Normativo — {audit.name}",
        "",
        f"- **Organización:** {audit.organization}",
        f"- **Normativa:** {audit.framework.name} ({audit.framework.version})",
        f"- **Auditor principal:** {audit.auditor_lead or 'No especificado'}",
        f"- **Alcance:** {audit.scope or 'General'}",
        f"- **Fecha de emisión:** {generated_at}",
        "",
        "## 1. Resumen Ejecutivo",
        "",
        summary,
        "",
        "## 2. Indicadores de Cumplimiento",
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
        f"| Evidencias verificadas (SHA-256) | {stats.evidence_count} |",
        "",
        "## 3. Cumplimiento por Dominio",
        "",
        "| Dominio | Total | Conformes | Parciales | No conformes | Cumplimiento |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]

    for dom in stats.by_domain:
        lines.append(
            f"| {dom.domain} | {dom.total} | {dom.compliant} | {dom.partial} | {dom.non_compliant} | {dom.compliance_rate}% |"
        )

    lines.extend(["", "## 4. Detalle de Controles y Evidencias", ""])
    for ctrl in audit.controls:
        st = STATUS_LABELS.get(ctrl.status, ctrl.status)
        crit = CRITICALITY_LABELS.get(ctrl.criticality, ctrl.criticality)
        lines.extend(
            [
                f"### {ctrl.code} — {ctrl.title}",
                f"- **Dominio:** {ctrl.domain} | **Criticidad:** {crit} | **Estado:** {st} | **Madurez:** {ctrl.maturity_level}/5",
                f"- **Responsable:** {ctrl.responsible or 'Sin asignar'}",
                f"- **Hallazgos:** {ctrl.findings or 'Sin hallazgos registrados.'}",
                f"- **Recomendaciones:** {ctrl.recommendations or 'Sin recomendaciones adicionales.'}",
            ]
        )
        if ctrl.field_notes:
            lines.append(f"- **Notas de campo:** {ctrl.field_notes}")
        if ctrl.evidences:
            lines.append("- **Evidencias adjuntas (Cadena de custodia SHA-256):**")
            for ev in ctrl.evidences:
                lines.append(
                    f"  - `{ev.original_filename}` ({ev.file_kind}, {ev.size_bytes} B, origen: {ev.source}) — "
                    f"SHA-256: `{ev.sha256_hash}`"
                )
        lines.append("")

    if audit.document_analyses:
        lines.extend(["## 5. Análisis IA de Documentos Masivos / Volcados Técnicos", ""])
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
                    lines.append(f"| {f.get('severity', '').upper()} | {f.get('location', '')} | {f.get('category', '')} | {snip} |")
                lines.append("")

    return "\n".join(lines)


def generate_pdf_report(db: Session, audit: AuditProject) -> bytes:
    """Build a polished executive & technical PDF report with embedded image evidences."""
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M UTC")

    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=1.8 * cm,
        rightMargin=1.8 * cm,
        topMargin=2.0 * cm,
        bottomMargin=2.0 * cm,
        title=f"Informe {audit.name}",
        author=audit.auditor_lead or "Urraka",
    )

    styles = getSampleStyleSheet()
    navy = colors.HexColor("#0f172a")
    accent = colors.HexColor("#0ea5e9")
    slate = colors.HexColor("#475569")
    light_bg = colors.HexColor("#f1f5f9")

    title_style = ParagraphStyle(
        "NGTitle", parent=styles["Title"], fontName="Helvetica-Bold", fontSize=20, textColor=navy, spaceAfter=8
    )
    subtitle_style = ParagraphStyle(
        "NGSub", parent=styles["Normal"], fontSize=11, textColor=slate, spaceAfter=14
    )
    h1_style = ParagraphStyle(
        "NGH1", parent=styles["Heading1"], fontName="Helvetica-Bold", fontSize=14, textColor=navy, spaceBefore=14, spaceAfter=6
    )
    h2_style = ParagraphStyle(
        "NGH2", parent=styles["Heading2"], fontName="Helvetica-Bold", fontSize=11, textColor=accent, spaceBefore=10, spaceAfter=4
    )
    body_style = ParagraphStyle(
        "NGBody", parent=styles["Normal"], fontSize=9.5, leading=13.5, textColor=colors.HexColor("#1e293b"), spaceAfter=5
    )
    mono_style = ParagraphStyle(
        "NGMono", parent=styles["Normal"], fontName="Courier", fontSize=7.5, leading=10, textColor=slate
    )

    story: list = []

    # Header block
    story.append(Paragraph("URRAKA · INFORME DE CUMPLIMIENTO Y AUDITORÍA", subtitle_style))
    story.append(Paragraph(escape(audit.name), title_style))

    meta_table = Table(
        [
            ["Organización", audit.organization, "Normativa", f"{audit.framework.code} ({audit.framework.version})"],
            ["Auditor principal", audit.auditor_lead or "No especificado", "Fecha de emisión", generated_at],
            ["Alcance", audit.scope or "Sistemas de información corporativos", "Estado", audit.status],
        ],
        colWidths=[3.0 * cm, 5.7 * cm, 3.0 * cm, 5.7 * cm],
    )
    meta_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), light_bg),
                ("BACKGROUND", (2, 0), (2, -1), light_bg),
                ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                ("FONTNAME", (2, 0), (2, -1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("PADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    story.append(meta_table)
    story.append(Spacer(1, 12))

    # Executive Summary
    story.append(Paragraph("1. Resumen Ejecutivo", h1_style))
    for para in summary.split("\n\n"):
        if para.strip():
            story.append(Paragraph(escape(para.strip()).replace("\n", "<br/>"), body_style))

    # KPI Summary
    story.append(Paragraph("2. Indicadores Clave de Cumplimiento", h1_style))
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
        colWidths=[2.9 * cm] * 6,
    )
    kpi_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8.5),
                ("FONTSIZE", (0, 1), (-1, 1), 11),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("BACKGROUND", (0, 1), (-1, 1), light_bg),
                ("PADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(kpi_table)
    story.append(Spacer(1, 10))

    # Domain breakdown
    story.append(Paragraph("3. Desglose por Dominio Normativo", h1_style))
    dom_rows = [["Dominio", "Total", "Conformes", "Parciales", "No conf.", "% Cumpl."]]
    for dom in stats.by_domain:
        dom_rows.append(
            [dom.domain, str(dom.total), str(dom.compliant), str(dom.partial), str(dom.non_compliant), f"{dom.compliance_rate}%"]
        )
    dom_table = Table(dom_rows, colWidths=[7.4 * cm, 1.8 * cm, 2.1 * cm, 2.1 * cm, 2.0 * cm, 2.0 * cm])
    dom_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), navy),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("ALIGN", (1, 0), (-1, -1), "CENTER"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
                ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(dom_table)
    story.append(PageBreak())

    # Detailed controls + embedded evidence images
    story.append(Paragraph("4. Evaluación Detallada de Controles y Evidencias", h1_style))
    for ctrl in audit.controls:
        st_label = STATUS_LABELS.get(ctrl.status, ctrl.status)
        crit_label = CRITICALITY_LABELS.get(ctrl.criticality, ctrl.criticality)
        story.append(Paragraph(escape(f"{ctrl.code} — {ctrl.title}"), h2_style))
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
            story.append(Paragraph("<b>Evidencias adjuntas (Cadena de Custodia SHA-256):</b>", body_style))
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
                story.append(Paragraph(f"SHA-256: {ev.sha256_hash}", mono_style))
                if ev.notes:
                    story.append(Paragraph(f"Nota evidencia: {escape(ev.notes)}", body_style))

                if ev.file_kind == "image":
                    img_info = _safe_image_png_bytes(db, ev)
                    if img_info:
                        png_bytes, w, h = img_info
                        target_w = min(13.5 * cm, w * 0.0264 * cm)
                        target_h = target_w * (h / float(w))
                        if target_h > 9.0 * cm:
                            target_h = 9.0 * cm
                            target_w = target_h * (w / float(h))
                        story.append(Spacer(1, 4))
                        story.append(RLImage(io.BytesIO(png_bytes), width=target_w, height=target_h))
                        story.append(Spacer(1, 6))
        story.append(Spacer(1, 6))

    if audit.document_analyses:
        story.append(PageBreak())
        story.append(Paragraph("5. Análisis IA de Documentos Masivos / Volcados Técnicos", h1_style))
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
                ft = Table(f_rows, colWidths=[1.8 * cm, 2.7 * cm, 4.1 * cm, 8.8 * cm])
                ft.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), navy),
                            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                            ("FONTSIZE", (0, 0), (-1, -1), 7.8),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, light_bg]),
                            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5e1")),
                            ("PADDING", (0, 0), (-1, -1), 4),
                        ]
                    )
                )
                story.append(Spacer(1, 4))
                story.append(ft)
                story.append(Spacer(1, 10))

    doc.build(story)
    return buf.getvalue()


def generate_docx_report(db: Session, audit: AuditProject) -> bytes:
    """Build an editable Microsoft Word (.docx) compliance report with embedded evidence images."""
    stats = compute_audit_stats(audit)
    summary = audit.executive_summary.strip() or draft_executive_summary(audit)["executive_summary"]
    generated_at = datetime.now(timezone.utc).strftime("%d/%m/%Y %H:%M UTC")

    document = Document()
    title = document.add_heading(f"Informe de Cumplimiento — {audit.name}", level=0)
    for run in title.runs:
        run.font.color.rgb = RGBColor(15, 23, 42)

    p_meta = document.add_paragraph()
    p_meta.add_run("Organización: ").bold = True
    p_meta.add_run(f"{audit.organization}\n")
    p_meta.add_run("Normativa: ").bold = True
    p_meta.add_run(f"{audit.framework.name} ({audit.framework.version})\n")
    p_meta.add_run("Auditor principal: ").bold = True
    p_meta.add_run(f"{audit.auditor_lead or 'No especificado'}\n")
    p_meta.add_run("Alcance: ").bold = True
    p_meta.add_run(f"{audit.scope or 'General'}\n")
    p_meta.add_run("Fecha de emisión: ").bold = True
    p_meta.add_run(generated_at)

    document.add_heading("1. Resumen Ejecutivo", level=1)
    for para in summary.split("\n\n"):
        if para.strip():
            document.add_paragraph(para.strip())

    document.add_heading("2. Indicadores de Cumplimiento", level=1)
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

    document.add_heading("3. Desglose por Dominio", level=1)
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
    document.add_heading("4. Detalle de Controles y Cadena de Custodia", level=1)

    for ctrl in audit.controls:
        document.add_heading(f"{ctrl.code} — {ctrl.title}", level=2)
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
            document.add_paragraph("Evidencias adjuntas (SHA-256):", style="List Bullet")
            for ev in ctrl.evidences:
                ep = document.add_paragraph(style="List Bullet")
                ep.add_run(f"{ev.title or ev.original_filename} ({ev.original_filename}, origen={ev.source})\n").bold = True
                hash_run = ep.add_run(f"SHA-256: {ev.sha256_hash}")
                hash_run.font.size = Pt(8)
                if ev.notes:
                    ep.add_run(f"\nNota: {ev.notes}")

                if ev.file_kind == "image":
                    img_info = _safe_image_png_bytes(db, ev)
                    if img_info:
                        png_bytes, _, _ = img_info
                        document.add_picture(io.BytesIO(png_bytes), width=Inches(4.8))

    if audit.document_analyses:
        document.add_page_break()
        document.add_heading("5. Análisis IA de Documentos Masivos / Volcados Técnicos", level=1)
        for an in audit.document_analyses:
            document.add_heading(an.original_filename, level=2)
            p_info = document.add_paragraph()
            p_info.add_run(
                f"Volumen: {an.units_scanned:,}/{an.total_units:,} {an.unit_label} | "
                f"Hallazgos relevantes: {an.relevant_hits_count:,} | PII redactados: {an.pii_redacted_count:,} | "
                f"SHA-256: {an.sha256_hash}"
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
