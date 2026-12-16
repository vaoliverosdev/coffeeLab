"""Private, on-demand coffee reports. Calendar periods follow São Paulo."""
from collections import defaultdict
from datetime import timedelta
from statistics import mean

from backend.calendar_days import brew_day, midnight_utc
from backend.models import BrewSnapshot, Coffee, Extraction, Recipe, SensoryLog


def average(values):
    return round(mean(values), 2) if values else None


def ranks(rows, key):
    groups = defaultdict(list)
    labels = {}
    for row in rows:
        name = " ".join((row[key] or "").split())
        if not name:
            continue
        code = name.casefold()
        if key == "method" and code in ("v60", "hario v60"):
            code = "v60"
        labels.setdefault(code, name)
        groups[code].append(row["rating"])
    items = [dict(name=labels[k], n=len(v), score=average(v)) for k, v in groups.items()]
    return sorted(items, key=lambda x: (-x["score"], -x["n"], x["name"]))[:5]


def summarize(rows, tastes, start, today, period):
    current = [r for r in rows if start <= r["day"] <= today]
    rated = [r for r in current if r["rating"]]
    previous = [r["rating"] for r in rows if r["day"] < start and r["rating"]]
    best = sorted(rated, key=lambda r: (r["rating"], r["day"], r["id"]), reverse=True)[:3]
    buckets = defaultdict(list)
    for day, scores in tastes:
        if start <= day <= today:
            bucket = day.replace(day=1) if period == "year" else day
            buckets[bucket].append(scores)
    series = [dict(day=day, n=len(values), scores=[average(col) for col in zip(*values)])
              for day, values in sorted(buckets.items())]
    methods = ranks(rated, "method")
    return dict(start=start, end=today, brews=len(current), days=len({r["day"] for r in current}),
                tastes=sum(b["n"] for b in series), series=series, best=best,
                rated=len(rated), score=average([r["rating"] for r in rated]),
                previous=average(previous), previous_n=len(previous),
                methods=methods, origins=ranks(rated, "origin"), processes=ranks(rated, "process"))


def report(db, uid, today, period):
    start = {"week": today - timedelta(days=today.weekday()), "month": today.replace(day=1),
             "year": today.replace(month=1, day=1)}[period]
    stop = midnight_utc(today + timedelta(days=1))
    since = midnight_utc(start - timedelta(days=(today-start).days + 1))
    e, c, s, r = Extraction, Coffee, BrewSnapshot, Recipe
    query = (db.query(e.id, e.extraction_date, e.rating, c.name, c.origin, c.process,
                      s.method, r.method)
             .outerjoin(c, (c.id == e.coffee_id) & (c.user_id == uid))
             .outerjoin(s, s.extraction_id == e.id)
             .outerjoin(r, (r.id == e.recipe_id) & (r.user_id == uid))
             .filter(e.user_id == uid, e.extraction_date >= since, e.extraction_date < stop))
    rows = [dict(id=i, day=brew_day(dt), rating=rating, coffee=name, origin=origin,
                 process=process, method=method or fallback)
            for i, dt, rating, name, origin, process, method, fallback in query]
    t = SensoryLog
    logs = (db.query(t.created_at, t.aroma_score, t.acidity_score, t.body_score,
                     t.sweetness_score, t.aftertaste_score)
            .filter(t.user_id == uid, t.created_at >= midnight_utc(start), t.created_at < stop))
    return summarize(rows, [(brew_day(dt), scores) for dt, *scores in logs], start, today, period)
