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
    log = SensoryLog(
        user_id=u.id,
        coffee_id=payload.coffee_id,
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
    logs = db.query(SensoryLog).filter(SensoryLog.user_id == u.id).all()

    if not logs:
        return SensoryUserProfileResponse(
            total_evaluations=0,
            avg_aroma=0.0,
            avg_acidity=0.0,
            avg_body=0.0,
            avg_sweetness=0.0,
            avg_aftertaste=0.0,
            top_notes=[],
            preferred_roast=None,
            suggestions=[
                "Registre pelo menos uma degustação no Diário Sensorial para gerar seu perfil."
            ],
        )

    count = len(logs)
    avg_aroma = round(sum(l.aroma_score for l in logs) / count, 1)
    avg_acidity = round(sum(l.acidity_score for l in logs) / count, 1)
    avg_body = round(sum(l.body_score for l in logs) / count, 1)
    avg_sweetness = round(sum(l.sweetness_score for l in logs) / count, 1)
    avg_aftertaste = round(sum(l.aftertaste_score for l in logs) / count, 1)

    # Extração de notas mais percebidas
    all_notes = []
    for log in logs:
        perceived_notes = log.perceived_notes or ""
        notes_split = [
            note.strip().capitalize()
            for note in perceived_notes.replace(",", ";").split(";")
            if note.strip()
        ]
        all_notes.extend(notes_split)

    from collections import Counter

    top_notes = [item[0] for item in Counter(all_notes).most_common(5)]

    # Gera sugestões automáticas baseadas nas preferências
    suggestions = []
    if avg_acidity > 7.0:
        suggestions.append(
            "Você aprecia alta acidez! Experimente métodos como Hario V60 com grãos lavados de altitude (ex: Quênia ou Colômbia)."
        )
    if avg_body > 7.0:
        suggestions.append(
            "Seu perfil indica preferência por corpo denso. Experimente Prensa Francesa ou Aeropress com filtros de metal."
        )
    if avg_sweetness < 5.0:
        suggestions.append(
            "Dica de extração: Tente ajustar a moagem um pouco mais fina ou elevar ligeiramente a temperatura para maximizar a extração de doçura."
        )
    if not suggestions:
        suggestions.append("Seu paladar está bem equilibrado entre acidez, corpo e doçura!")

    return SensoryUserProfileResponse(
        total_evaluations=count,
        avg_aroma=avg_aroma,
        avg_acidity=avg_acidity,
        avg_body=avg_body,
        avg_sweetness=avg_sweetness,
        avg_aftertaste=avg_aftertaste,
        top_notes=top_notes,
        preferred_roast="Média",
        suggestions=suggestions,
    )
