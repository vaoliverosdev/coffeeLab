"""A batch consumes beans at immersion, and creates history only at filtration."""
from datetime import timedelta, timezone
from sqlalchemy.exc import IntegrityError

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from backend.cold_schemas import StartCold
from backend.config import utc_now
from backend.inventory import record_movement
from backend.models import BrewSnapshot, Coffee, ColdBatch, Extraction, Recipe, Stock, StockAudit
from backend.schemas import RecipeResponse
from backend.services.errors import ServiceError


def utc(value):
    return value.astimezone(timezone.utc).replace(tzinfo=None)


def active(db, uid):
    return db.query(ColdBatch).filter_by(user_id=uid, status="active")


def view(batch):
    return dict(key=batch.key, status=batch.status, plan=batch.plan,
                started=batch.started_at.replace(tzinfo=timezone.utc),
                due=batch.due_at.replace(tzinfo=timezone.utc),
                extraction_id=batch.extraction_id, result=batch.result)


def schedule(start, due, now, hours, zone, quiet):
    step = timedelta(hours=hours)
    when = start + step
    updates = []
    while when < due:
        instant = when.replace(tzinfo=timezone.utc)
        if when > now and (not quiet or 7 <= instant.astimezone(zone).hour < 22):
            updates.append(instant.isoformat())
        when += step
    return updates


def start(db, uid, data):
    key = str(data.operation_id)
    request = data.model_dump(mode="json")

    for field in ("interval_hours", "quiet", "zone"):
        if request[field] == StartCold.model_fields[field].default:
            request.pop(field)
    try:
        zone = ZoneInfo(data.zone)
    except (ValueError, ZoneInfoNotFoundError):
        raise ServiceError(422, "Fuso horário indisponível.") from None

    def replay(batch):
        if batch.plan["request"] != request:
            raise ServiceError(409, "Esta infusão já foi iniciada com outros dados.")
        return view(batch)

    previous = db.get(ColdBatch, (uid, key))
    if previous:
        return replay(previous)
    now = utc_now()
    started = utc(data.started_at)
    if started > now + timedelta(minutes=1) or now - started > timedelta(hours=48):
        raise ServiceError(422, "Escolha um início nas últimas 48 horas.")
    started = min(now, started)
    recipe = db.query(Recipe).filter_by(user_id=uid, id=data.recipe_id).with_for_update().first()
    coffee = db.query(Coffee).filter_by(user_id=uid, id=data.coffee_id).with_for_update().first()
    if not recipe or recipe.method != "Cold Brew" or not coffee:
        raise ServiceError(404, "Café ou receita de Cold Brew indisponível.")
    snapshot = RecipeResponse.model_validate(recipe).model_dump(mode="json", exclude={"coffee"})
    snapshot["coffee_id"] = coffee.id
    batch = ColdBatch(user_id=uid, key=key, coffee_id=coffee.id, recipe_id=recipe.id,
                      started_at=started, due_at=started + timedelta(minutes=data.minutes),
                      notified=not data.notify,
                      plan=dict(request=request, recipe=snapshot, coffee=coffee.name))
    if data.notify and data.interval_hours:
        batch.plan["updates"] = schedule(started, batch.due_at, now, data.interval_hours, zone, data.quiet)
    try:
        db.add(batch)
        db.flush()
        stock = db.query(Stock).filter_by(coffee_id=coffee.id)
        if not stock.filter(Stock.current_quantity >= data.dose).update(
            {Stock.current_quantity: Stock.current_quantity - data.dose, Stock.is_opened: True},
            synchronize_session=False,
        ):
            raise ServiceError(409, "Saldo insuficiente para iniciar a infusão.")
        batch.movement_id = record_movement(
            db, uid, stock.populate_existing().one(), -data.dose, "consumo",
            "Cold Brew · " + recipe.name, occurred_at=started,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        previous = db.get(ColdBatch, (uid, key))
        if previous:
            return replay(previous)
        raise
    except Exception:
        db.rollback()
        raise
    return view(batch)


def close(db, uid, key, data=None):
    # Conditional update is atomic on both SQLite and PostgreSQL.
    status = "finished" if data else "discarded"
    changed = active(db, uid).filter_by(key=key).update(
        {ColdBatch.status: status}, synchronize_session=False
    )
    batch = db.query(ColdBatch).filter_by(user_id=uid, key=key).populate_existing().first()
    if not batch:
        raise ServiceError(404, "Infusão não encontrada.")
    if not changed:
        if batch.status != status or (data and batch.result["request"] != data.model_dump(mode="json")):
            raise ServiceError(409, "Esta infusão já foi encerrada. Atualize o histórico.")
        return view(batch)
    if data:
        end = utc(data.finished_at)
        seconds = int((end - batch.started_at).total_seconds())
        if seconds < 1 or end > utc_now() + timedelta(minutes=5):
            raise ServiceError(422, "Confira o horário de filtragem.")
        plan = batch.plan["request"]
        recipe = dict(batch.plan["recipe"])
        details = dict(filtered=data.filtered, dilution=data.dilution,
                       volume=round(data.filtered + data.dilution, 2),
                       minutes=plan["minutes"], style=plan["style"], filtration=plan["filtration"])
        recipe["cold_result"] = details
        extraction = Extraction(user_id=uid, recipe_id=batch.recipe_id, coffee_id=batch.coffee_id,
                                total_time=seconds, extraction_date=end, rating=data.rating,
                                notes=data.notes.strip() or "Cold Brew")
        extraction.snapshot = BrewSnapshot(recipe_data=recipe, recipe_name=recipe["name"],
                                           method="Cold Brew", dose=plan["dose"],
                                           planned_water=plan["water"], actual_water=plan["water"])
        db.add(extraction)
        db.flush()
        batch.extraction_id = extraction.id
        batch.result = dict(request=data.model_dump(mode="json"), **details)
        db.query(StockAudit).filter_by(user_id=uid, movement_id=batch.movement_id).update(
            {StockAudit.extraction_id: extraction.id}
        )
    db.commit()
    return view(batch)
