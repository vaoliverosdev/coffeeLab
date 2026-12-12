import hashlib
from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from backend.database import get_db
from backend.models import (
    Coffee,
    Extraction,
    ExtractionReceipt,
    Recipe,
    Stock,
    StockMovement,
)
from backend.schemas import ExtractionCreate, ExtractionResponse, ExtractionResult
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
        db.query(Extraction)
        .options(
            joinedload(Extraction.coffee), joinedload(Extraction.recipe).joinedload(Recipe.coffee)
        )
        .filter(Extraction.user_id == u.id)
        .order_by(desc(Extraction.extraction_date), Extraction.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    return extractions


@router.post("/api/extractions", response_model=ExtractionResult)
async def record_extraction(
    ext_in: ExtractionCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    payload = ext_in.model_dump(exclude={"operation_id"})
    user_id = u.id
    key = str(ext_in.operation_id) if ext_in.operation_id else None
    fingerprint = hashlib.sha256(ext_in.model_dump_json().encode()).hexdigest()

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
    dose = rec.coffee_weight if rec and coffee_id is not None else 0.0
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
        if dose:
            stock = db.query(Stock).filter_by(coffee_id=coffee_id)
            changed = stock.filter(Stock.current_quantity >= dose).update(
                {Stock.current_quantity: Stock.current_quantity - dose},
                synchronize_session=False,
            )
            if not changed:
                raise HTTPException(
                    409, "Estoque insuficiente ou indisponível. Confira o saldo e tente novamente."
                )
            db.add(
                StockMovement(
                    stock_id=stock.one().id,
                    quantity_changed=-dose,
                    action_type="consumo",
                    notes=f"Preparo da receita: {rec.name}",
                )
            )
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
