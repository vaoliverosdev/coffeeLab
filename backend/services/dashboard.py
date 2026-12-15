from datetime import timedelta
from backend.calendar_days import brew_day, midnight_utc

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from backend.forecast import stock_forecasts
from backend.models import BrewSnapshot, Coffee, Extraction, Recipe, Stock


def dashboard(db: Session, user_id: int, now):
    today = brew_day(now)
    start = midnight_utc(today)
    tomorrow = midnight_utc(today + timedelta(days=1))
    owner = Coffee.user_id == user_id
    stocks = select(func.count()).select_from(Stock).join(Coffee).where(owner)
    low = Stock.current_quantity <= Stock.min_quantity
    history = select(Extraction.id).where(Extraction.user_id == user_id)
    stmt = select(
        select(func.count(Coffee.id)).where(owner).scalar_subquery().label("coffees"),
        select(Coffee.name)
        .where(owner, Coffee.is_favorite.is_(True))
        .order_by(Coffee.name, Coffee.id)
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
        .where(Recipe.user_id == user_id)
        .scalar_subquery()
        .label("recipes"),
        history.exists().label("has_extractions"),
        history.with_only_columns(func.count(Extraction.id))
        .where(
            Extraction.extraction_date >= start,
            Extraction.extraction_date < tomorrow,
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
            func.coalesce(BrewSnapshot.recipe_name, Recipe.name).label("recipe"),
        )
        .outerjoin(BrewSnapshot, BrewSnapshot.extraction_id == Extraction.id)
        .outerjoin(Coffee, (Coffee.id == Extraction.coffee_id) & owner)
        .outerjoin(Recipe, (Recipe.id == Extraction.recipe_id) & (Recipe.user_id == user_id))
        .filter(Extraction.user_id == user_id)
        .order_by(Extraction.extraction_date.desc(), Extraction.id.desc())
        .limit(3)
    )
    result["recent"] = [row._asdict() for row in recent]
    days = [today - timedelta(days=i) for i in range(6, -1, -1)]
    boundaries = [midnight_utc(day) for day in days] + [tomorrow]
    stamp = Extraction.extraction_date
    totals = db.query(*[
        func.count(case(((stamp >= left) & (stamp < right), 1)))
        for left, right in zip(boundaries, boundaries[1:])
    ]).filter(Extraction.user_id == user_id, stamp >= boundaries[0], stamp < tomorrow).one()
    result["week"] = [dict(day=day, count=n) for day, n in zip(days, totals)]
    balances = [
        dict(
            name=item.coffee.name,
            grams=round(item.current_quantity, 1),
            days=forecast.days_left,
            favorite=item.coffee.is_favorite,
        )
        for item, forecast, _ in stock_forecasts(
            db, user_id, now
        )
    ]
    result["grams"] = round(sum(b["grams"] for b in balances), 1)
    result["pick"] = max(
        (b for b in balances if b["grams"] > 0),
        key=lambda b: (b["favorite"], b["grams"]),
        default=None,
    )
    return result
