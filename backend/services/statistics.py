"""Return chart series and counters, never full recipes, photos or diary entries."""
from collections import Counter
from datetime import timedelta

from sqlalchemy import and_, func

from backend.calendar_days import brew_day, midnight_utc
from backend.config import utc_now
from backend.models import BrewSnapshot as Snap, Coffee, Extraction as Brew, ExtractionReceipt, Recipe


def statistics(db, uid, period, method, profile):
    today = brew_day(utc_now())
    kind = func.coalesce(Snap.method, Recipe.method, "Outro")
    base = (db.query(kind.label("kind")).select_from(Brew)
            .outerjoin(Snap, Snap.extraction_id == Brew.id)
            .outerjoin(Recipe, and_(Recipe.id == Brew.recipe_id, Recipe.user_id == uid))
            .filter(Brew.user_id == uid))
    choices = [row.kind for row in base.distinct().order_by(kind)]
    result = Snap.recipe_data["cold_result"]
    query = (base.outerjoin(Coffee, and_(Coffee.id == Brew.coffee_id, Coffee.user_id == uid))
             .outerjoin(ExtractionReceipt, and_(ExtractionReceipt.user_id == uid,
                                               ExtractionReceipt.extraction_id == Brew.id))
             .add_columns(Brew.extraction_date, Brew.total_time, Brew.rating, Coffee.name,
                          Brew.coffee_id, Snap.actual_water,
                          func.coalesce(Snap.dose, func.nullif(ExtractionReceipt.deducted, 0)).label("grams"),
                          result["volume"].as_float().label("volume"),
                          result["filtered"].as_float().label("filtered")))
    if period != "all":
        start = (today.replace(month=1, day=1) if period == "year"
                 else today - timedelta(days=int(period)-1))
        query = query.filter(Brew.extraction_date >= midnight_utc(start),
                             Brew.extraction_date < midnight_utc(today + timedelta(days=1)))
    if method != "all":
        query = query.filter(kind == method)
    if profile != "all":
        query = query.filter(Coffee.sensory_notes.icontains(profile, autoescape=True))

    month = today.replace(day=1)
    months = {}
    for _ in range(6):
        months[month.isoformat()[:7]] = 0
        month = (month - timedelta(days=1)).replace(day=1)
    methods, coffees, days, ratios = Counter(), Counter(), Counter(), Counter()
    grams = water = measured = missing = 0
    count = seconds = volume = filtered = yields = 0
    best, recent = None, []
    for row in query.order_by(Brew.extraction_date.desc(), Brew.id.desc()).yield_per(256):
        day = brew_day(row.extraction_date)
        if 0 <= (today-day).days < 42:
            days[day.isoformat()] += 1
        key = day.isoformat()[:7]
        if key in months:
            months[key] += row.grams or 0
        methods[row.kind] += 1
        if row.name:
            coffees[(row.coffee_id, row.name)] += 1
        grams += row.grams or 0
        missing += row.grams is None
        water += row.actual_water or 0
        measured += row.actual_water is not None
        if row.kind != "Cold Brew":
            continue
        count += 1
        seconds += row.total_time
        if row.grams and row.actual_water:
            ratios[f"1:{row.actual_water/row.grams:.1f}"] += 1
        if row.volume is not None and row.filtered is not None:
            volume += row.volume
            filtered += row.filtered
            yields += 1
        if row.name and row.rating and (not best or row.rating > best["rating"]):
            best = dict(name=row.name, rating=row.rating)
        if len(recent) < 5:
            recent.append(dict(name=row.name, hours=row.total_time/3600, rating=row.rating))

    return dict(today=today, choices=choices, totalExtractions=sum(methods.values()),
                totalConsumption=round(grams, 2), missingDose=missing, measured=measured,
                water=round(water, 2), methodCounts=dict(methods), monthlyData=dict(sorted(months.items())),
                countsByDay=dict(days), favMethod=max(methods, key=methods.get, default="Nenhum"),
                favCoffeeName=max(coffees, key=coffees.get, default=(None, "Nenhum"))[1],
                cold=dict(count=count, hours=seconds/3600/count if count else 0,
                          ratio=max(ratios, key=ratios.get, default=None),
                          filtered=round(filtered/yields) if yields else None,
                          volume=round(volume/yields) if yields else None, best=best, recent=recent))
