from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Coffee, Extraction, SensoryLog
from backend.schemas import (
    SensoryLogCreate,
    SensoryLogResponse,
    SensoryUserProfileResponse,
)
from backend.security import get_current_user, get_token_from_header
from backend.sensory_profile import profile_for

router = APIRouter()


@router.get("/api/sensory-logs", response_model=List[SensoryLogResponse])
async def get_sensory_logs(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    return (
        db.query(SensoryLog)
        .filter(SensoryLog.user_id == u.id)
        .order_by(desc(SensoryLog.created_at))
        .all()
    )


@router.post("/api/sensory-logs", response_model=SensoryLogResponse)
async def create_sensory_log(
    payload: SensoryLogCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    if payload.coffee_id is not None:
        coffee = (
            db.query(Coffee).filter(Coffee.id == payload.coffee_id, Coffee.user_id == u.id).first()
        )
        if not coffee:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    coffee_id = payload.coffee_id
    if payload.brew_rating is not None and payload.extraction_id is None:
        raise HTTPException(400, "Selecione um preparo para dar estrelas.")
    if payload.extraction_id is not None:
        extraction = (
            db.query(Extraction)
            .filter(Extraction.id == payload.extraction_id, Extraction.user_id == u.id)
            .first()
        )
        if not extraction:
            raise HTTPException(status_code=400, detail="A extração selecionada é inválida.")
        if payload.coffee_id is not None and payload.coffee_id != extraction.coffee_id:
            raise HTTPException(400, "O café não corresponde à extração.")
        coffee_id = extraction.coffee_id
        if payload.brew_rating is not None:
            extraction.rating = payload.brew_rating
    log = SensoryLog(
        user_id=u.id,
        coffee_id=coffee_id,
        extraction_id=payload.extraction_id,
        aroma_score=payload.aroma_score,
        acidity_score=payload.acidity_score,
        body_score=payload.body_score,
        sweetness_score=payload.sweetness_score,
        aftertaste_score=payload.aftertaste_score,
        perceived_notes=payload.perceived_notes,
        unperceived_notes=payload.unperceived_notes,
        comments=payload.comments,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log


@router.get("/api/sensory-explorer/profile", response_model=SensoryUserProfileResponse)
async def get_sensory_profile(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    return profile_for(db, u.id)
