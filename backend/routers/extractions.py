import hashlib
from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from backend.database import get_db
from backend.inventory import record_movement
from backend.models import (
    BrewComparison,
    Coffee,
    Extraction,
    ExtractionReceipt,
    Recipe,
    SensoryLog,
    Stock,
)
from backend.schemas import (
    ExtractionCreate,
    ExtractionResponse,
    ExtractionResult,
    RecipeResponse,
)
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.get("/api/extractions", response_model=List[ExtractionResponse])
async def get_extractions(
    limit: Annotated[int | None, Query(ge=1, le=100)] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    extractions = (
        db.query(Extraction, ExtractionReceipt.deducted)
        .outerjoin(
            ExtractionReceipt,
            (ExtractionReceipt.extraction_id == Extraction.id)
            & (ExtractionReceipt.user_id == Extraction.user_id),
        )
        .options(
            joinedload(Extraction.coffee), joinedload(Extraction.recipe).joinedload(Recipe.coffee)
        )
        .filter(Extraction.user_id == u.id)
        .order_by(desc(Extraction.extraction_date), Extraction.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    result = []
    for row, dose in extractions:
        row.coffee_weight = dose or None
        result.append(row)
    return result


def repeat_source(db: Session, user_id: int, source_id: int):
    source = db.query(Extraction).filter_by(user_id=user_id, id=source_id).first()
    if not source:
        raise HTTPException(404, "Preparo não encontrado.")
    if not source.recipe_id or not source.coffee_id:
        raise HTTPException(409, "Para repetir, escolha um preparo com café e receita disponíveis.")
    receipt = (
        db.query(ExtractionReceipt).filter_by(user_id=user_id, extraction_id=source.id).first()
    )
    return source, receipt.deducted if receipt and receipt.deducted > 0 else None


@router.get("/api/extractions/{source_id}/repeat")
async def preview_repeat(
    source_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    user = await get_current_user(db, token=authorization)
    source, recorded = repeat_source(db, user.id, source_id)
    recipe = db.query(Recipe).filter_by(user_id=user.id, id=source.recipe_id).first()
    coffee = db.query(Coffee).filter_by(user_id=user.id, id=source.coffee_id).first()
    if not recipe or not coffee:
        raise HTTPException(409, "Café ou receita indisponível.")
    stock = db.query(Stock).filter_by(coffee_id=coffee.id).first()
    log = (
        db.query(SensoryLog)
        .filter_by(user_id=user.id, extraction_id=source.id, coffee_id=coffee.id)
        .order_by(SensoryLog.created_at.desc(), SensoryLog.id.desc())
        .first()
    )
    score = None
    if log:
        score = (
            log.aroma_score
            + log.acidity_score
            + log.body_score
            + log.sweetness_score
            + log.aftertaste_score
        ) / 5
    return {
        "recipe": RecipeResponse.model_validate(recipe),
        "coffee_id": coffee.id,
        "coffee_name": coffee.name,
        "dose": recorded or recipe.coffee_weight,
        "water": round(recipe.water_weight * (recorded or recipe.coffee_weight) / recipe.coffee_weight, 1),
        "recorded": recorded is not None,
        "available": stock.current_quantity if stock else 0,
        "previous_seconds": source.total_time,
        "previous_score": score,
    }


@router.post("/api/extractions", response_model=ExtractionResult)
async def record_extraction(
    ext_in: ExtractionCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    payload = ext_in.model_dump(exclude={"brew_dose", "operation_id", "repeat_of", "repeat_dose"})
    user_id = u.id
    key = str(ext_in.operation_id) if ext_in.operation_id else None
    if (ext_in.repeat_of is None) != (ext_in.repeat_dose is None):
        raise HTTPException(422, "Informe o preparo de origem e a dose juntos.")
    # Keep the original serialized payload for retries from earlier PWA versions.
    exclude = {"repeat_of", "repeat_dose"} if ext_in.repeat_of is None else set()
    if ext_in.brew_dose is None:
        exclude.add("brew_dose")
    elif not key or not ext_in.recipe_id or not ext_in.coffee_id or ext_in.repeat_of:
        raise HTTPException(422, "Escolha a receita e o café para ajustar a dose.")
    fingerprint = hashlib.sha256(ext_in.model_dump_json(exclude=exclude).encode()).hexdigest()

    def result(extraction, dose):
        extraction.stock_deducted = dose
        return extraction

    def replay(receipt):
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, "Este preparo já foi registrado com outros dados.")
        return result(db.get(Extraction, receipt.extraction_id), receipt.deducted)

    if key:
        receipt = db.get(ExtractionReceipt, (user_id, key))
        if receipt:
            return replay(receipt)

    rec = None

    if ext_in.recipe_id is not None:
        rec = db.query(Recipe).filter(Recipe.id == ext_in.recipe_id, Recipe.user_id == u.id).first()
        if not rec:
            raise HTTPException(status_code=400, detail="A receita selecionada é inválida.")
        if payload.get("coffee_id") is None and rec.coffee_id is not None:
            payload["coffee_id"] = rec.coffee_id

    if payload.get("coffee_id") is not None:
        coffee = (
            db.query(Coffee)
            .filter(Coffee.id == payload["coffee_id"], Coffee.user_id == u.id)
            .first()
        )
        if not coffee:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")

    coffee_id = payload["coffee_id"]
    dose = (ext_in.brew_dose or rec.coffee_weight) if rec and coffee_id is not None else 0.0
    if ext_in.repeat_of is not None:
        source, recorded = repeat_source(db, user_id, ext_in.repeat_of)
        if not key or not rec or rec.id != source.recipe_id or ext_in.coffee_id != source.coffee_id:
            raise HTTPException(409, "A receita ou o café não corresponde ao preparo selecionado.")
        dose = recorded or rec.coffee_weight
        if ext_in.repeat_dose != dose:
            raise HTTPException(409, "A dose mudou. Revise o preparo antes de confirmar.")
    extraction = Extraction(**payload, user_id=user_id)
    try:
        db.add(extraction)
        db.flush()
        if key:
            # Reserve the key before touching inventory, even for concurrent retries.
            db.add(
                ExtractionReceipt(
                    user_id=user_id,
                    operation_id=key,
                    fingerprint=fingerprint,
                    extraction_id=extraction.id,
                    deducted=dose,
                )
            )
            db.flush()
        if ext_in.repeat_of is not None:
            db.add(BrewComparison(user_id=user_id, first_id=ext_in.repeat_of, second_id=extraction.id))
        if dose:
            stock = db.query(Stock).filter_by(coffee_id=coffee_id)
            changed = stock.filter(Stock.current_quantity >= dose).update(
                {Stock.current_quantity: Stock.current_quantity - dose, Stock.is_opened: True},
                synchronize_session=False,
            )
            if not changed:
                raise HTTPException(
                    409, "Estoque insuficiente ou indisponível. Confira o saldo e tente novamente."
                )
            balance = stock.populate_existing().one()
            record_movement(db, user_id, balance, -dose, "consumo",
                            f"Preparo #{extraction.id}: {rec.name}", extraction=extraction.id)
        elif coffee_id is not None:
            # Manual brews can open a package without recording a dose.
            stock = db.query(Stock).filter_by(coffee_id=coffee_id)
            changed = stock.filter_by(is_opened=False).update(
                {Stock.is_opened: True}, synchronize_session=False
            )
            if changed:
                record_movement(db, user_id, stock.populate_existing().one(), 0, "abertura",
                                f"Preparo manual #{extraction.id}", extraction=extraction.id)
        db.commit()
    except IntegrityError:
        db.rollback()
        receipt = db.get(ExtractionReceipt, (user_id, key)) if key else None
        if receipt:
            return replay(receipt)
        raise
    except Exception:
        db.rollback()
        raise
    return result(extraction, dose)
