"""Barista profile, progress and deliberately shared recipe copies."""

import base64
from collections import Counter
from datetime import timedelta
from secrets import token_urlsafe
from typing import Annotated, Literal

from backend.services.reports import report

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from backend.config import utc_now
from backend.calendar_days import brew_day
from backend.database import get_db
from backend.models import (
    BaristaProfile,
    Coffee,
    Extraction,
    Recipe,
    RecipeLink,
    SensoryLog,
    User,
)
from backend.services.community import accessible
from backend.security import get_current_user, get_token_from_header
from image_storage import encode_image

router = APIRouter(prefix="/api/studio")
Database = Annotated[Session, Depends(get_db)]
Token = Annotated[str | None, Depends(get_token_from_header)]


class Profile(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, str_to_lower=False)
    handle: str = Field(pattern=r"^[a-z0-9_]{3,24}$")
    bio: str = Field("", max_length=240)
    methods: str = Field("", max_length=120)
    visible: bool = False
    cover: str | None = Field(None, max_length=800000)


def card(p):
    if not p:
        return {}
    return dict(
        handle=p.handle,
        bio=p.bio,
        methods=p.methods,
        visible=p.visible,
        cover=base64.b64encode(p.cover).decode() if p.cover else None,
    )


@router.put("/me")
async def save_profile(data: Profile, db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    p = db.get(BaristaProfile, uid) or BaristaProfile(user_id=uid)
    for k, v in data.model_dump(exclude={"cover"}).items():
        setattr(p, k, v)
    if data.cover is not None:
        try:
            image = base64.b64decode(data.cover, validate=True)
        except ValueError:
            raise HTTPException(422, "Capa inválida.")
        p.cover = await run_in_threadpool(encode_image, image, False) if image else None
    db.add(p)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Esse nome de usuário já está em uso.")
    return card(p)


@router.get("/public/{handle}")
async def public(handle: str, db: Database, response: Response, token: Token):
    # Public cards stay shareable outside the app. Signed-in readers respect blocks.
    viewer = await get_current_user(db, token=token) if token else None
    response.headers["Cache-Control"] = "no-store"
    p = (
        db.query(BaristaProfile)
        .join(User, User.id == BaristaProfile.user_id)
        .filter(BaristaProfile.handle == handle, BaristaProfile.visible.is_(True), User.is_active.is_(True))
        .filter(*(accessible(viewer.id) if viewer else ()))
        .first()
    )
    if not p:
        raise HTTPException(404, "Perfil indisponível.")
    return card(p)


@router.get("/reports/{period}")
async def private_report(period: Literal["week", "month", "year"], db: Database, token: Token):
    user = await get_current_user(db, token=token)
    return report(db, user.id, brew_day(utc_now()), period)


@router.get("/me")
async def dashboard(db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    today = brew_day(utc_now())
    week = today - timedelta(days=today.weekday())
    month = today.replace(day=1)
    dates = Counter(
        brew_day(d) for (d,) in db.query(Extraction.extraction_date).filter_by(user_id=uid)
    )
    tastes = [brew_day(d) for (d,) in db.query(SensoryLog.created_at).filter_by(user_id=uid)]
    count = sum(dates.values())
    streak = 0
    day = today if today in dates else today - timedelta(days=1)
    while day in dates:
        streak += 1
        day -= timedelta(days=1)
    xp = count * 10 + len(tastes) * 5
    levels = [
        (0, "Aprendiz"),
        (50, "Explorador"),
        (150, "Entusiasta"),
        (350, "Barista"),
        (750, "Especialista"),
        (1500, "Mestre do Café"),
    ]
    level = max(i for i, (goal, _) in enumerate(levels) if xp >= goal)

    def period(start):
        return dict(
            brews=sum(n for d, n in dates.items() if d >= start),
            days=sum(d >= start for d in dates),
            tastes=sum(d >= start for d in tastes),
        )

    return dict(
        profile=card(db.get(BaristaProfile, uid)),
        xp=xp,
        level=levels[level][1],
        next_xp=levels[level + 1][0] if level + 1 < len(levels) else None,
        count=count,
        tastes=len(tastes),
        streak=streak,
        week=period(week),
        month=period(month),
        year=period(month.replace(month=1)),
        today=today,
        favorites=[
            name
            for (name,) in db.query(Coffee.name)
            .filter_by(user_id=uid, is_favorite=True)
            .order_by(Coffee.id.desc())
            .limit(5)
        ],
    )


@router.post("/links/{rid}")
async def create_link(rid: int, db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    recipe = db.query(Recipe).filter_by(id=rid, user_id=uid).with_for_update().first()
    if not recipe:
        raise HTTPException(404, "Receita indisponível.")
    link = db.get(RecipeLink, rid)
    if not link:
        fields = (
            "name method coffee_weight water_weight grind_size water_temp description steps".split()
        )
        link = RecipeLink(
            recipe_id=rid, code=token_urlsafe(24), snapshot={k: getattr(recipe, k) for k in fields}
        )
        db.add(link)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, "Tente abrir o link novamente.")
    return {"code": link.code}


@router.delete("/links/{rid}")
async def revoke(rid: int, db: Database, token: Token):
    uid = (await get_current_user(db, token=token)).id
    link = db.query(RecipeLink).join(Recipe).filter(Recipe.user_id == uid, Recipe.id == rid).first()
    if not link:
        raise HTTPException(404, "Link indisponível.")
    db.delete(link)
    db.commit()
    return {"ok": True}


@router.get("/copy/{code}")
def copy(code: str, db: Database, response: Response):
    response.headers["Cache-Control"] = "no-store"
    link = db.query(RecipeLink).join(Recipe).filter(RecipeLink.code == code).first()
    if not link:
        raise HTTPException(404, "Link inválido ou revogado.")
    return link.snapshot
