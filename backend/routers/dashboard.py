from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Coffee, Extraction, Recipe, Stock
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.get("/api/dashboard")
async def dashboard(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    user = await get_current_user(db, token=authorization)
    start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0, tzinfo=None
    )
    owner = Coffee.user_id == user.id
    stocks = select(func.count()).select_from(Stock).join(Coffee).where(owner)
    low = Stock.current_quantity <= Stock.min_quantity
    history = select(Extraction.id).where(Extraction.user_id == user.id)
    stmt = select(
        select(func.count(Coffee.id)).where(owner).scalar_subquery().label("coffees"),
        select(Coffee.name)
        .where(owner)
        .order_by(Coffee.is_favorite.desc(), Coffee.name)
        .limit(1)
        .scalar_subquery()
        .label("favorite"),
        stocks.scalar_subquery().label("stock"),
        stocks.where(low).scalar_subquery().label("low_stock"),
        select(Coffee.name)
        .join(Stock)
        .where(owner, low)
        .order_by(Stock.current_quantity, Stock.id)
        .limit(1)
        .scalar_subquery()
        .label("low_name"),
        select(func.count(Recipe.id))
        .where(Recipe.user_id == user.id)
        .scalar_subquery()
        .label("recipes"),
        history.exists().label("has_extractions"),
        history.with_only_columns(func.count(Extraction.id))
        .where(
            Extraction.extraction_date >= start,
            Extraction.extraction_date < start + timedelta(days=1),
        )
        .scalar_subquery()
        .label("today"),
    )
    return dict(db.execute(stmt).mappings().one())
