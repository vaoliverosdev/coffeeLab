from uuid import UUID
from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.config import utc_now
from backend.database import get_db
from backend.schemas import StockOverview, StockResponse, StockUpdate
from backend.security import get_current_user, get_token_from_header

from backend.services import stock as service

router = APIRouter()


@router.get("/api/stock", response_model=List[StockOverview])
async def list_stock(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.list_stock(db, uid)


@router.put("/api/stock/{stock_id}", response_model=StockResponse)
async def modify_stock_entry(
    stock_id: int,
    data_in: StockUpdate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.modify_stock_entry(db, uid, stock_id, data_in)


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
    return service.register_coffee_purchase(db, uid, stock_id, operation_id, quantity_added, notes)


@router.get("/api/stock/{stock_id}/movements")
async def get_stock_history(
    stock_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.get_stock_history(db, uid, stock_id)
