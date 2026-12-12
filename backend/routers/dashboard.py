from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.forecast import stock_forecasts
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
    result = dict(db.execute(stmt).mappings().one())
    recent = (
        db.query(
            Extraction.id,
            Extraction.total_time,
            Extraction.rating,
            Extraction.extraction_date,
            Coffee.name.label("coffee"),
            Recipe.name.label("recipe"),
        )
        .outerjoin(Coffee, (Coffee.id == Extraction.coffee_id) & owner)
        .outerjoin(Recipe, (Recipe.id == Extraction.recipe_id) & (Recipe.user_id == user.id))
        .filter(Extraction.user_id == user.id)
        .order_by(Extraction.extraction_date.desc(), Extraction.id.desc())
        .limit(3)
    )
    result["recent"] = [row._asdict() for row in recent]
    first = start - timedelta(days=6)
    counts = {
        str(day): n
        for day, n in db.query(func.date(Extraction.extraction_date), func.count())
        .filter(
            Extraction.user_id == user.id,
            Extraction.extraction_date >= first,
            Extraction.extraction_date < start + timedelta(days=1),
        )
        .group_by(func.date(Extraction.extraction_date))
    }
    result["week"] = [
        dict(
            day=(first + timedelta(days=i)).date(),
            count=counts.get(str((first + timedelta(days=i)).date()), 0),
        )
        for i in range(7)
    ]
    balances = [
        dict(
            name=item.coffee.name,
            grams=round(item.current_quantity, 1),
            days=forecast.days_left,
            favorite=item.coffee.is_favorite,
        )
        for item, forecast, _ in stock_forecasts(
            db, user.id, datetime.now(timezone.utc).replace(tzinfo=None)
        )
    ]
    result["grams"] = round(sum(b["grams"] for b in balances), 1)
    result["pick"] = max(
        (b for b in balances if b["grams"] > 0),
        key=lambda b: (b["favorite"], b["grams"]),
        default=None,
    )
    return result
