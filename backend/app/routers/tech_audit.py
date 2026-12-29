"""Defensive Technical Audit API router (Authorized Service/Port/CVE Patch Analysis)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routers.ai_config import get_or_create_ai_config
from app.security import get_client_ip, get_current_user, record_audit_log
from app.tech_audit import analyze_exposed_services

router = APIRouter(prefix="/api/v1/tech-audit", tags=["Auditoría Técnica Defensiva (Puertos y Parches)"])


class TechInventoryAnalyzeRequest(BaseModel):
    asset_name: str = Field(default="Servidor Corporativo", min_length=2, max_length=160)
    inventory_text: str = Field(min_length=4, max_length=50000)


@router.post("/analyze-services")
def analyze_services_inventory(
    payload: TechInventoryAnalyzeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ai_cfg = get_or_create_ai_config(db, current_user)
    result = analyze_exposed_services(
        payload.inventory_text,
        asset_name=payload.asset_name.strip(),
        user_ai_config=ai_cfg,
    )
    record_audit_log(
        db,
        action="tech_audit.services_analyzed",
        resource_type="tech_inventory",
        resource_id=payload.asset_name[:60],
        details=(
            f"Inventario '{payload.asset_name}': {result['services_parsed']} servicios, "
            f"{result['findings_count']} hallazgos ({result['critical_count']} críticos)"
        ),
        user=current_user,
        ip_address=get_client_ip(request),
    )
    db.commit()
    return result
