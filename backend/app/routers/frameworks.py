"""Compliance frameworks catalog endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.database import get_db
from app.models import Framework, User
from app.schemas import ControlTemplateOut, FrameworkDetailOut, FrameworkOut
from app.security import get_current_user

router = APIRouter(prefix="/api/v1/frameworks", tags=["Normativas"])


@router.get("", response_model=list[FrameworkOut])
def list_frameworks(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    frameworks = db.scalars(
        select(Framework).options(selectinload(Framework.controls)).order_by(Framework.code)
    ).all()
    return [
        FrameworkOut(
            id=fw.id,
            code=fw.code,
            name=fw.name,
            version=fw.version,
            jurisdiction=fw.jurisdiction,
            description=fw.description,
            control_count=len(fw.controls),
        )
        for fw in frameworks
    ]


@router.get("/{code}", response_model=FrameworkDetailOut)
def get_framework(
    code: str,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    fw = db.scalar(
        select(Framework)
        .where(Framework.code == code.upper())
        .options(selectinload(Framework.controls))
    )
    if not fw:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Normativa no encontrada.")
    return FrameworkDetailOut(
        id=fw.id,
        code=fw.code,
        name=fw.name,
        version=fw.version,
        jurisdiction=fw.jurisdiction,
        description=fw.description,
        control_count=len(fw.controls),
        controls=[ControlTemplateOut.model_validate(c) for c in fw.controls],
    )
