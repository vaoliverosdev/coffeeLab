from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.config import utc_now
from backend.database import get_db
from backend.forecast import stock_forecasts
from backend.models import Coffee, Stock, StockMovement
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

    if "current_quantity" in payload and payload["current_quantity"] != old_qty:
        diff = payload["current_quantity"] - old_qty
        db.add(
            StockMovement(
                stock_id=stk.id,
                quantity_changed=diff,
                action_type="ajuste",
                notes="Ajuste manual de inventário",
            )
        )

    if "is_opened" in payload and payload["is_opened"] != stk.is_opened:
        if payload["is_opened"] is True:
            db.add(
                StockMovement(
                    stock_id=stk.id,
                    quantity_changed=0.0,
                    action_type="abertura",
                    notes="Pacote aberto para consumo",
                )
            )

    for k, v in payload.items():
        setattr(stk, k, v)
    db.commit()
    db.refresh(stk)
    return stk


@router.post("/api/stock/{stock_id}/refill", response_model=StockResponse)
async def register_coffee_purchase(
    stock_id: int,
    quantity_added: float = Query(..., ge=1),
    notes: Optional[str] = Query(None),
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    stk = db.query(Stock).join(Coffee).filter(Stock.id == stock_id, Coffee.user_id == u.id).first()
    if not stk:
        raise HTTPException(status_code=404, detail="Estoque não encontrado.")

    stk.current_quantity = Stock.current_quantity + quantity_added
    db.add(
        StockMovement(
            stock_id=stk.id,
            quantity_changed=quantity_added,
            action_type="compra",
            notes=notes or "Nova remessa adicionada",
        )
    )
    db.commit()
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
    return (
        db.query(StockMovement)
        .filter(StockMovement.stock_id == stk.id)
        .order_by(desc(StockMovement.created_at))
        .all()
    )
