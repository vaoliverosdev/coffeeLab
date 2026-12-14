from uuid import UUID
from sqlalchemy.exc import IntegrityError
from backend.inventory import record_movement
from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.config import utc_now
from backend.database import get_db
from backend.forecast import stock_forecasts
from backend.models import Coffee, Stock, StockMovement, StockAudit
from backend.schemas import StockOverview, StockResponse, StockUpdate
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.get("/api/stock", response_model=List[StockOverview])
async def list_stock(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    result = []
    for item, forecast, _ in stock_forecasts(db, u.id, utc_now()):
        item.forecast = forecast
        result.append(item)
    return result


@router.put("/api/stock/{stock_id}", response_model=StockResponse)
async def modify_stock_entry(
    stock_id: int,
    data_in: StockUpdate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    stk = (
        db.query(Stock)
        .join(Coffee)
        .filter(Stock.id == stock_id, Coffee.user_id == u.id)
        .with_for_update(of=Stock)
        .first()
    )
    if not stk:
        raise HTTPException(404, "Registro de estoque inexistente.")
    if data_in.expected_updated_at is not None and data_in.expected_updated_at != stk.updated_at:
        raise HTTPException(409, "O estoque mudou. Atualize o saldo antes de refazer o ajuste.")

    old_qty = stk.current_quantity
    payload = data_in.model_dump(exclude_unset=True, exclude={"expected_updated_at"})

    was_open = stk.is_opened
    previous_min = stk.min_quantity
    for k, v in payload.items():
        setattr(stk, k, v)
    if old_qty != stk.current_quantity:
        record_movement(db, u.id, stk, stk.current_quantity - old_qty, "ajuste", "Ajuste manual de inventário")
    if was_open != stk.is_opened:
        record_movement(db, u.id, stk, 0, "abertura" if stk.is_opened else "fechamento",
                        "Pacote aberto" if stk.is_opened else "Pacote lacrado")
    if previous_min != stk.min_quantity:
        record_movement(db, u.id, stk, 0, "limite", f"Mínimo: {previous_min:g} g → {stk.min_quantity:g} g")
    db.commit()
    db.refresh(stk)
    return stk


@router.post("/api/stock/{stock_id}/refill", response_model=StockResponse)
async def register_coffee_purchase(
    stock_id: int,
    operation_id: UUID,
    quantity_added: float = Query(..., ge=1, le=100000, allow_inf_nan=False),
    notes: Optional[str] = Query(None, max_length=255),
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    key = str(operation_id)
    description = notes or "Nova remessa adicionada"
    owned = db.query(Stock).join(Coffee).filter(Stock.id == stock_id, Coffee.user_id == uid)
    stk = owned.with_for_update(of=Stock).first()
    if not stk:
        raise HTTPException(404, "Estoque não encontrado.")

    def replay():
        prior = (db.query(StockMovement)
                 .join(StockAudit, StockAudit.movement_id == StockMovement.id)
                 .filter(StockAudit.user_id == uid, StockAudit.purchase_key == key).first())
        if not prior:
            return None
        if (prior.stock_id, prior.quantity_changed, prior.notes) != (stock_id, quantity_added, description):
            raise HTTPException(409, "Esta compra já foi registrada com dados diferentes.")
        return owned.populate_existing().one()

    existing = replay()
    if existing is not None:
        return existing
    try:
        stk.current_quantity = Stock.current_quantity + quantity_added
        db.flush()
        db.refresh(stk)
        record_movement(db, uid, stk, quantity_added, "compra", description, purchase=key)
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = replay()
        if existing is None:
            raise
        return existing
    db.refresh(stk)
    return stk


@router.get("/api/stock/{stock_id}/movements")
async def get_stock_history(
    stock_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    stk = db.query(Stock).join(Coffee).filter(Stock.id == stock_id, Coffee.user_id == u.id).first()
    if not stk:
        raise HTTPException(status_code=404, detail="Estoque não encontrado.")
    rows = (db.query(StockMovement, StockAudit)
            .outerjoin(StockAudit, StockAudit.movement_id == StockMovement.id)
            .filter(StockMovement.stock_id == stk.id)
            .order_by(desc(StockMovement.id)).all())
    return [
        dict(id=m.id, stock_id=m.stock_id, quantity_changed=m.quantity_changed,
             action_type=m.action_type, notes=m.notes, created_at=m.created_at,
             before_g=a.before_g if a else None, after_g=a.after_g if a else None,
             extraction_id=a.extraction_id if a else None, opened=a.opened if a else None)
        for m, a in rows
    ]
