"""Generate clean, PII-scrubbed SFT (ChatML) & DPO training datasets for nerdix-auditor.

Usage:
    python ml-training/build_compliance_dataset.py --out-dir ml-training/output
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

# Reuse Urraka's official compliance catalog
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.seed_frameworks import FRAMEWORKS_CATALOG  # noqa: E402

SYSTEM_PROMPT = (
    "Eres Nerdix, un modelo especializado en cumplimiento normativo de ciberseguridad "
    "(ENS RD 311/2022, ISO/IEC 27001:2022, RGPD/LOPDGDD y Directiva NIS2). Respondes siempre en "
    "español técnico riguroso, sin inventar artículos, sin exponer datos personales (PII) y "
    "respetando el formato JSON solicitado."
)

PII_RULES = [
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL_REDACTED]"),
    (re.compile(r"\b\d{8}[A-HJ-NP-TV-Z]\b", re.I), "[DNI_NIE_REDACTED]"),
    (re.compile(r"(?i)(password|secret|token)\s*=\s*\S+"), r"\1=[SECRET_REDACTED]"),
]


def scrub_pii(text: str) -> str:
    cleaned = text
    for pat, repl in PII_RULES:
        cleaned = pat.sub(repl, cleaned)
    return cleaned


def build_datasets(out_dir: Path) -> dict[str, int]:
    out_dir.mkdir(parents=True, exist_ok=True)
    sft_rows: list[dict] = []
    dpo_rows: list[dict] = []

    scenarios = [
        ("compliant", 4, "Evidencia documental firmada, vigente y verificada en inspección con SHA-256."),
        ("partial", 2, "Medida implantada parcialmente; falta formalización documental o cobertura total."),
        ("non_compliant", 1, "Ausencia de implantación verificable durante la entrevista técnica y revisión."),
    ]

    for fw in FRAMEWORKS_CATALOG:
        fw_code = fw["code"]
        fw_name = fw["name"]
        for ctrl in fw["controls"]:
            for status_val, maturity, note in scenarios:
                user_msg = scrub_pii(
                    f"Normativa: {fw_name} ({fw_code})\n"
                    f"Control: {ctrl['code']} - {ctrl['title']} ({ctrl['domain']})\n"
                    f"Criticidad: {ctrl['criticality']}\n"
                    f"Descripción: {ctrl['description']}\n"
                    f"Guía: {ctrl['guidance']}\n"
                    f"Evidencia esperada: {ctrl['expected_evidence']}\n"
                    f"Observación de auditoría: {note}\n"
                    "Devuelve JSON estricto con findings, recommendations, suggested_status y suggested_maturity."
                )

                if status_val == "compliant":
                    findings = (
                        f"El control {ctrl['code']} ({ctrl['title']}) bajo {fw_code} se encuentra adecuadamente "
                        f"implantado y respaldado por evidencias verificadas con cadena de custodia SHA-256."
                    )
                    recs = (
                        f"Mantener revisiones anuales del control {ctrl['code']} y conservar evidencias actualizadas "
                        f"({ctrl['expected_evidence']})."
                    )
                elif status_val == "partial":
                    findings = (
                        f"Implantación parcial del control {ctrl['code']} ({ctrl['title']}) bajo {fw_code}. "
                        f"Se requieren evidencias completas conforme a: {ctrl['expected_evidence']}."
                    )
                    recs = (
                        f"Completar la implantación en <= 60 días siguiendo la guía ({ctrl['guidance']}) y "
                        "aportar evidencias firmadas y verificables."
                    )
                else:
                    findings = (
                        f"No conformidad detectada en {ctrl['code']} ({ctrl['title']}) bajo {fw_code} "
                        f"(criticidad {ctrl['criticality']}). No existen evidencias de implantación efectiva."
                    )
                    recs = (
                        f"[Acción prioritaria <= 30 días] Implantar de inmediato los requisitos de {ctrl['code']}: "
                        f"{ctrl['guidance']} Documentar y archivar: {ctrl['expected_evidence']}."
                    )

                assistant_json = json.dumps(
                    {
                        "findings": findings,
                        "recommendations": recs,
                        "suggested_status": status_val,
                        "suggested_maturity": maturity,
                    },
                    ensure_ascii=False,
                )

                sft_rows.append(
                    {
                        "messages": [
                            {"role": "system", "content": SYSTEM_PROMPT},
                            {"role": "user", "content": user_msg},
                            {"role": "assistant", "content": assistant_json},
                        ]
                    }
                )

            # Add DPO preference pair per control (strict grounded vs hallucinated/vague)
            dpo_prompt = (
                f"Evalúa el control {ctrl['code']} ({ctrl['title']}) de {fw_code} cuando el cliente no ha "
                "aportado ninguna evidencia documental todavía."
            )
            dpo_rows.append(
                {
                    "prompt": dpo_prompt,
                    "chosen": json.dumps(
                        {
                            "findings": (
                                f"Sin evidencias aportadas para {ctrl['code']} ({fw_code}). "
                                f"No puede acreditarse cumplimiento sin revisar: {ctrl['expected_evidence']}."
                            ),
                            "recommendations": f"Solicitar y verificar: {ctrl['expected_evidence']}.",
                            "suggested_status": "non_compliant",
                            "suggested_maturity": 0,
                        },
                        ensure_ascii=False,
                    ),
                    "rejected": "El control parece cumplirse correctamente en general. Se recomienda seguir mejorando.",
                }
            )

    # Forensic massive dump triage synthetic examples (e.g. 55,000-page iPhone audit)
    forensic_sample = scrub_pii(
        "Extracto anonimizado de volcado forense iPhone (55.200 páginas):\n"
        "- Página 12400: backup unencrypted detected user juan@empresa.es DNI 12345678Z\n"
        "- Página 28110: CVE-2025-24201 outdated iOS firmware & jailbreak Cydia\n"
        "- Página 41990: MFA disabled on MDM portal password=Secret123!\n"
        "Mapea controles ENS/RGPD afectados y redacta conclusiones sin exponer PII."
    )
    sft_rows.append(
        {
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": forensic_sample},
                {
                    "role": "assistant",
                    "content": json.dumps(
                        {
                            "impacted_controls": ["mp.info.3", "op.acc.1", "RGPD-32", "A.8.8"],
                            "severity": "critical",
                            "summary": (
                                "El volcado forense anonimizado revela riesgos críticos en movilidad corporativa: "
                                "copia sin cifrar (Pág. 12400), indicador de jailbreak y CVE-2025-24201 (Pág. 28110) "
                                "y ausencia de MFA en portal MDM (Pág. 41990). Requiere remediación inmediata en < 72h."
                            ),
                        },
                        ensure_ascii=False,
                    ),
                },
            ]
        }
    )

    split_idx = max(1, int(len(sft_rows) * 0.85))
    train_rows = sft_rows[:split_idx]
    val_rows = sft_rows[split_idx:]

    def _write_jsonl(path: Path, rows: list[dict]) -> None:
        with path.open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")

    _write_jsonl(out_dir / "sft_train.jsonl", train_rows)
    _write_jsonl(out_dir / "sft_val.jsonl", val_rows)
    _write_jsonl(out_dir / "dpo_pairs.jsonl", dpo_rows)

    return {"sft_train": len(train_rows), "sft_val": len(val_rows), "dpo_pairs": len(dpo_rows)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Urraka compliance SFT/DPO datasets.")
    parser.add_argument("--out-dir", default=str(ROOT / "ml-training" / "output"))
    args = parser.parse_args()
    stats = build_datasets(Path(args.out_dir))
    print("Datasets generados correctamente:", json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main()
