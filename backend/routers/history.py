from datetime import date, datetime, timedelta
from backend.calendar_days import midnight_utc
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, contains_eager

from backend.database import get_db
from backend.models import (
    BrewComparison,
    BrewSnapshot,
    BrewFavorite,
    Coffee,
    Extraction,
    ExtractionReceipt,
    Recipe,
    SensoryLog,
)
from backend.schemas import ExtractionResponse
from backend.security import get_current_user, get_token_from_header

router = APIRouter(prefix="/api/history")
Database = Annotated[Session, Depends(get_db)]
Token = Annotated[str | None, Depends(get_token_from_header)]
Offset = Annotated[int, Query(ge=0)]
PAGE = 20


def brews(db, uid):
    # Rank before joining so a second tasting never duplicates a brew.
    s = SensoryLog
    latest = (
        db.query(
            s.extraction_id,
            s.coffee_id,
            s.perceived_notes,
            s.aroma_score,
            s.acidity_score,
            s.body_score,
            s.sweetness_score,
            s.aftertaste_score,
            (
                (
                    s.aroma_score
                    + s.acidity_score
                    + s.body_score
                    + s.sweetness_score
                    + s.aftertaste_score
                )
                / 5.0
            ).label("score"),
            func.row_number()
            .over(
                partition_by=(s.extraction_id, s.coffee_id),
                order_by=(s.created_at.desc(), s.id.desc()),
            )
            .label("position"),
        )
        .filter(s.user_id == uid, s.extraction_id.isnot(None))
        .subquery()
    )
    return (
        db.query(
            Extraction,
            latest.c.score,
            BrewFavorite.extraction_id,
            latest.c.aroma_score,
            latest.c.acidity_score,
            latest.c.body_score,
            latest.c.sweetness_score,
            latest.c.aftertaste_score,
        )
        .outerjoin(BrewSnapshot, BrewSnapshot.extraction_id == Extraction.id)
        .outerjoin(Coffee, and_(Extraction.coffee_id == Coffee.id, Coffee.user_id == uid))
        .outerjoin(Recipe, and_(Extraction.recipe_id == Recipe.id, Recipe.user_id == uid))
        .outerjoin(
            latest,
            and_(
                latest.c.extraction_id == Extraction.id,
                latest.c.coffee_id == Extraction.coffee_id,
                latest.c.position == 1,
            ),
        )
        .outerjoin(
            BrewFavorite,
            and_(BrewFavorite.user_id == uid, BrewFavorite.extraction_id == Extraction.id),
        )
        .filter(Extraction.user_id == uid)
    ), latest.c


def records(query):
    rows = query.options(
        contains_eager(Extraction.snapshot),
        contains_eager(Extraction.coffee),
        contains_eager(Extraction.recipe).joinedload(Recipe.coffee),
    ).all()
    return [
        dict(
            **ExtractionResponse.from_brew(row).model_dump(),
            score=float(score) if score is not None else None,
            favorite=fav is not None,
            attributes=attributes if score is not None else None,
        )
        for row, score, fav, *attributes in rows
    ]


@router.get("")
async def history(
    db: Database,
    token: Token,
    offset: Offset = 0,
    cursor: Annotated[str | None, Query(max_length=80)] = None,
    q: str = Query("", max_length=100),
    method: str = Query("", max_length=100),
    start: date | None = None,
    end: date | None = None,
    minimum: int = Query(0, ge=0, le=10),
    favorites: bool = False,
    order: Literal["recent", "oldest", "best"] = "recent",
    recipe_id: int | None = None,
):
    uid = (await get_current_user(db, token=token)).id
    if start and end and start > end:
        raise HTTPException(422, "A data inicial deve vir antes da final.")
    query, tasting = brews(db, uid)
    score = tasting.score
    if q.strip():
        query = query.filter(
            or_(
                *(
                    field.icontains(q.strip(), autoescape=True)
                    for field in (
                        Coffee.name,
                        func.coalesce(BrewSnapshot.recipe_name, Recipe.name),
                        func.coalesce(BrewSnapshot.method, Recipe.method),
                        Extraction.notes,
                        tasting.perceived_notes,
                    )
                )
            )
        )
    if method:
        query = query.filter(func.coalesce(BrewSnapshot.method, Recipe.method) == method)
    if recipe_id is not None:
        query = query.filter(Extraction.recipe_id == recipe_id)
    if favorites:
        query = query.filter(BrewFavorite.extraction_id.isnot(None))
    if minimum:
        query = query.filter(score >= minimum)
    if start:
        query = query.filter(Extraction.extraction_date >= midnight_utc(start))
    if end and end < date.max:
        query = query.filter(Extraction.extraction_date < midnight_utc(end + timedelta(days=1)))
    rank = func.coalesce(score, -1)
    if cursor is not None:
        try:
            mode, stamp, raw_id, raw_score = cursor.split("|")
            when, ident, points = datetime.fromisoformat(stamp), int(raw_id), float(raw_score)
            if (mode != order or offset or when.tzinfo or not 0 < ident <= 2147483647
                    or not -1 <= points <= 10):
                raise ValueError
        except (ValueError, OverflowError):
            raise HTTPException(422, "Cursor de histórico inválido.") from None
        date_col, pk = Extraction.extraction_date, Extraction.id
        after = or_(date_col < when, and_(date_col == when, pk < ident))
        if order == "oldest":
            after = or_(date_col > when, and_(date_col == when, pk > ident))
        if order == "best":
            after = or_(rank < points, and_(rank == points, after))
        query = query.filter(after)
    if order == "best":
        query = query.order_by(rank.desc())
    if order == "oldest":
        query = query.order_by(Extraction.extraction_date, Extraction.id)
    else:
        query = query.order_by(Extraction.extraction_date.desc(), Extraction.id.desc())
    rows = records((query.offset(offset) if offset else query).limit(PAGE + 1))
    next_cursor = None
    if len(rows) > PAGE:
        last = rows[PAGE - 1]
        points = last["score"] if last["score"] is not None else -1
        next_cursor = f"{order}|{last['extraction_date'].isoformat()}|{last['id']}|{points}"
    return {"items": rows[:PAGE], "more": len(rows) > PAGE, "next_cursor": next_cursor}


@router.get("/highlights")
async def highlights(db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    query, tasting = brews(db, uid)
    rated = query.filter(tasting.score.isnot(None))
    best = records(
        rated.order_by(
            tasting.score.desc(), Extraction.extraction_date.desc(), Extraction.id.desc()
        ).limit(1)
    )
    avg = func.avg(tasting.score)
    recipe = (
        rated.filter(Recipe.id.isnot(None))
        .with_entities(Recipe.id, Recipe.name, Recipe.is_favorite, avg, func.count())
        .group_by(Recipe.id, Recipe.name, Recipe.is_favorite)
        .order_by(avg.desc(), func.count().desc(), Recipe.id)
        .first()
    )
    methods = (
        query.with_entities(func.coalesce(BrewSnapshot.method, Recipe.method).label("brew_method"))
        .distinct()
        .order_by("brew_method")
    )
    return {
        "best": best[0] if best else None,
        "methods": [m for (m,) in methods if m],
        "recipe": dict(
            id=recipe[0],
            name=recipe[1],
            favorite=recipe[2],
            score=float(recipe[3]),
            count=recipe[4],
        )
        if recipe
        else None,
    }


def save(db, model, values, enabled):
    if not enabled:
        db.query(model).filter_by(**values).delete()
        db.commit()
    elif not db.query(model).filter_by(**values).first():
        db.add(model(**values))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if not db.query(model).filter_by(**values).first():
                raise HTTPException(409, "O preparo não está mais disponível.")
    return {"saved": enabled}


@router.put("/favorites/{brew_id}")
async def favorite(brew_id: int, enabled: bool, db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    if not db.query(Extraction.id).filter_by(user_id=uid, id=brew_id).first():
        raise HTTPException(404, "Preparo não encontrado.")
    return save(db, BrewFavorite, dict(user_id=uid, extraction_id=brew_id), enabled)


@router.put("/comparisons/{left}/{right}")
async def compare(left: int, right: int, enabled: bool, db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    first, second = sorted((left, right))
    if first == second:
        raise HTTPException(422, "Escolha dois preparos diferentes.")
    if (
        db.query(Extraction.id)
        .filter(Extraction.user_id == uid, Extraction.id.in_([first, second]))
        .count()
        != 2
    ):
        raise HTTPException(404, "Preparo não encontrado.")
    return save(db, BrewComparison, dict(user_id=uid, first_id=first, second_id=second), enabled)


@router.get("/comparisons")
async def comparisons(db: Database, token: Token, offset: Offset = 0):
    uid = (await get_current_user(db, token=token)).id
    pair = BrewComparison
    pairs = (
        db.query(pair)
        .filter_by(user_id=uid)
        .order_by(pair.created_at.desc(), pair.second_id.desc(), pair.first_id.desc())
        .offset(offset)
        .limit(PAGE + 1)
        .all()
    )
    ids = {i for p in pairs[:PAGE] for i in (p.first_id, p.second_id)}
    query, _ = brews(db, uid)
    items = (
        {item["id"]: item for item in records(query.filter(Extraction.id.in_(ids)))} if ids else {}
    )
    if items:
        doses = db.query(ExtractionReceipt.extraction_id, ExtractionReceipt.deducted).filter(
            ExtractionReceipt.user_id == uid, ExtractionReceipt.extraction_id.in_(ids)
        )
        for brew_id, dose in doses:
            if dose > 0 and brew_id in items:
                items[brew_id]["dose"] = dose
    return {
        "items": [
            [items[p.first_id], items[p.second_id]]
            for p in pairs[:PAGE]
            if p.first_id in items and p.second_id in items
        ],
        "more": len(pairs) > PAGE,
    }
