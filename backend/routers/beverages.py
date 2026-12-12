from typing import Annotated, List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Beverage
from backend.schemas import BeverageCreate, BeverageResponse
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.get("/api/beverages", response_model=List[BeverageResponse])
async def get_beverages(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    return db.query(Beverage).filter(Beverage.user_id == u.id).all()


@router.post("/api/beverages", response_model=BeverageResponse)
async def create_beverage(
    bev: BeverageCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    new_bev = Beverage(**bev.model_dump(), user_id=u.id)  # Use .dict() se for Pydantic v1
    db.add(new_bev)
    db.commit()
    db.refresh(new_bev)
    return new_bev


@router.put("/api/beverages/{bev_id}", response_model=BeverageResponse)
async def update_beverage(
    bev_id: int,
    data: BeverageCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    bev = db.query(Beverage).filter(Beverage.id == bev_id, Beverage.user_id == u.id).first()
    if not bev:
        raise HTTPException(status_code=404, detail="Bebida não encontrada")
    for k, v in data.model_dump().items():
        setattr(bev, k, v)
    db.commit()
    db.refresh(bev)
    return bev


@router.delete("/api/beverages/{bev_id}")
async def delete_beverage(
    bev_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    bev = db.query(Beverage).filter(Beverage.id == bev_id, Beverage.user_id == u.id).first()
    if not bev:
        raise HTTPException(status_code=404, detail="Bebida não encontrada")
    db.delete(bev)
    db.commit()
    return {"message": "Bebida removida"}
