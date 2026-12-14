"""Stock projections use confirmed consumption only, in São Paulo calendar days."""

from datetime import datetime, timedelta
from math import ceil

from sqlalchemy import and_, case, distinct, func
from sqlalchemy.orm import Session, contains_eager

from backend.calendar_days import brew_day, midnight_utc
from backend.models import Coffee, Stock, StockMovement
from backend.schemas import StockForecast

WINDOW = 30
MIN_ACTIVE = 3
LEAD = 7


def project(now, balance, minimum, first, active, grams):
    days = min(WINDOW, (brew_day(now) - brew_day(first)).days + 1) if first else 0
    rate = grams / days if active >= MIN_ACTIVE and days and grams > 0 else None

    def duration(amount):
        if amount <= 0:
            return 0
        return ceil(round(amount / rate, 9)) if rate else None

    until_min = duration(balance - minimum)
    return StockForecast(
        as_of=brew_day(now),
        observed_days=days,
        active_days=active,
        consumed_g=round(grams, 2),
        daily_g=round(rate, 2) if rate else None,
        next_week_g=round(rate * LEAD, 2) if rate else None,
        days_left=duration(balance),
        days_to_minimum=until_min,
        restock_soon=minimum > 0 and until_min is not None and 0 < until_min <= LEAD,
    )


def stock_forecasts(db: Session, uid: int, now: datetime):
    start = midnight_utc(brew_day(now) - timedelta(days=WINDOW - 1))
    movement = StockMovement
    used = and_(movement.action_type == "consumo", movement.quantity_changed < 0)
    recent = and_(used, movement.created_at >= start)
    stamp = movement.created_at
    if db.get_bind().dialect.name == "postgresql":
        local_day = func.date(func.timezone("America/Sao_Paulo", func.timezone("UTC", stamp)))
    else:
        # SQLite has no IANA database. Use the offset of the current forecast window.
        minutes = int((datetime.combine(brew_day(now), datetime.min.time()) -
                       midnight_utc(brew_day(now))).total_seconds() / 60)
        local_day = func.date(stamp, f"{minutes:+d} minutes")
    # A refill starts a new alert cycle, even when the new balance matches a prior cycle.
    stats = (
        db.query(
            movement.stock_id,
            func.min(case((used, movement.created_at))).label("first_use"),
            func.count(distinct(case((recent, local_day)))).label("active"),
            func.sum(case((recent, -movement.quantity_changed), else_=0)).label("grams"),
            func.max(case((movement.quantity_changed > 0, movement.id))).label("cycle"),
        )
        .join(Stock, Stock.id == movement.stock_id)
        .join(Coffee, Coffee.id == Stock.coffee_id)
        .filter(Coffee.user_id == uid, movement.created_at <= now)
        .group_by(movement.stock_id)
        .subquery()
    )
    rows = (
        db.query(Stock, stats.c.first_use, stats.c.active, stats.c.grams, stats.c.cycle)
        .join(Coffee, Coffee.id == Stock.coffee_id)
        .options(contains_eager(Stock.coffee))
        .outerjoin(stats, stats.c.stock_id == Stock.id)
        .filter(Coffee.user_id == uid)
        .order_by(Stock.current_quantity, Stock.id)
    )
    for item, first, active, grams, cycle in rows:
        forecast = project(
            now, item.current_quantity, item.min_quantity, first, active or 0, grams or 0
        )
        yield item, forecast, cycle or 0
