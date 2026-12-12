"""Signed-in community. Only explicit snapshots enter the feed."""

import base64
import os
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from starlette.concurrency import run_in_threadpool

from backend.config import utc_now
from backend.database import get_db
from backend.models import BaristaProfile as Profile
from backend.models import CommunityEntry as Entry
from backend.models import CommunityMark as Mark
from backend.models import CommunityRelation as Relation
from backend.models import CommunityReport as Report
from backend.models import Extraction, SensoryLog, User
from backend.security import get_current_user, get_token_from_header
from image_storage import encode_image

router = APIRouter(prefix="/api/community")
DB = Annotated[Session, Depends(get_db)]
Kind = Literal["brew", "taste"]
Cursor = Annotated[int | None, Query(gt=0)]
PAGE = 10


async def viewer(
    db: DB, response: Response, token: Annotated[str | None, Depends(get_token_from_header)]
):
    response.headers["Cache-Control"] = "private, no-store"
    return await get_current_user(db, token=token)


Member = Annotated[User, Depends(viewer)]


class Message(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    body: str = Field(min_length=1, max_length=800)


class Post(Message):
    kind: Kind | None = None
    source: int | None = Field(None, gt=0)
    photo: str | None = Field(None, max_length=800000)


class Flag(BaseModel):
    reason: Literal["Spam", "Assédio", "Conteúdo impróprio", "Privacidade", "Outro"]


def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Este item mudou. Atualize a comunidade.")


def moderator(user):
    allowed = os.getenv("COMMUNITY_MODERATORS", "").lower().split(",")
    return user.email_verified and user.email.lower() in {s.strip() for s in allowed if s.strip()}


def targets(uid, kind):
    return select(Relation.target).where(Relation.actor == uid, Relation.kind == kind)


def accessible(uid):
    return (
        Profile.visible.is_(True),
        User.is_active.is_(True),
        Profile.user_id.notin_(targets(uid, "block")),
        Profile.user_id.notin_(
            select(Relation.actor).where(Relation.target == uid, Relation.kind == "block")
        ),
    )


def entries(db, uid):
    return (
        db.query(Entry, Profile.handle)
        .join(Profile, Entry.author_id == Profile.user_id)
        .join(User, User.id == Profile.user_id)
        .filter(
            *accessible(uid),
            Entry.hidden.is_(False),
            Entry.id.notin_(select(Report.entry_id).where(Report.user_id == uid)),
        )
    )


def find(db, uid, eid, post_only=False):
    row = entries(db, uid).filter(Entry.id == eid).first()
    if not row or (post_only and row[0].parent_id is not None):
        raise HTTPException(404, "Publicação indisponível.")
    if row[0].parent_id is not None:
        find(db, uid, row[0].parent_id, True)
    return row[0]


def snapshot(row):
    if isinstance(row, Extraction):
        return {
            "kind": "brew",
            "time": row.total_time,
            "method": row.recipe.method
            if row.recipe and row.recipe.user_id == row.user_id
            else "Manual",
        }
    return {
        "kind": "taste",
        "scores": [
            row.aroma_score,
            row.acidity_score,
            row.body_score,
            row.sweetness_score,
            row.aftertaste_score,
        ],
    }


@router.get("/sources/{kind}")
def sources(kind: Kind, db: DB, user: Member, before: Cursor = None):
    model = Extraction if kind == "brew" else SensoryLog
    q = db.query(model).filter(model.user_id == user.id)
    if kind == "brew":
        q = q.options(joinedload(Extraction.recipe))
    if before:
        q = q.filter(model.id < before)
    return [
        {
            "id": r.id,
            "date": r.extraction_date if kind == "brew" else r.created_at,
            "card": snapshot(r),
        }
        for r in q.order_by(model.id.desc()).limit(20)
    ]


def publish_allowed(db, user):
    p = db.get(Profile, user.id)
    if not p or not p.visible:
        raise HTTPException(403, "Ative o perfil público para publicar ou comentar.")
    if (
        db.query(Entry.id)
        .filter(Entry.author_id == user.id, Entry.created_at >= utc_now() - timedelta(minutes=1))
        .limit(10)
        .count()
        >= 10
    ):
        raise HTTPException(429, "Aguarde um minuto antes de publicar novamente.")


@router.post("/posts", status_code=201)
async def publish(data: Post, db: DB, user: Member):
    publish_allowed(db, user)
    card = None
    if data.kind or data.source:
        model = Extraction if data.kind == "brew" else SensoryLog
        row = db.query(model).filter_by(user_id=user.id, id=data.source).first()
        if not data.kind or not row:
            raise HTTPException(422, "Escolha um registro seu.")
        card = snapshot(row)
    photo = None
    if data.photo:
        try:
            raw = base64.b64decode(data.photo, validate=True)
        except ValueError:
            raise HTTPException(422, "Foto inválida.")
        photo = await run_in_threadpool(encode_image, raw, True)
    entry = Entry(author_id=user.id, body=data.body, card=card, photo=photo)
    db.add(entry)
    commit(db)
    return {"id": entry.id}


def serialize(row, handle, uid):
    return dict(
        id=row.id,
        handle=handle,
        mine=row.author_id == uid,
        body=row.body,
        created=row.created_at,
        card=row.card,
        photo=base64.b64encode(row.photo).decode() if row.photo else None,
    )


@router.get("/posts")
def feed(
    db: DB,
    user: Member,
    mode: Literal["all", "following", "saved", "mine"] = "all",
    before: Cursor = None,
):
    uid = user.id
    p = db.get(Profile, uid)
    q = entries(db, uid).filter(Entry.parent_id.is_(None))
    if mode == "following":
        q = q.filter(Entry.author_id.in_(targets(uid, "follow")))
    elif mode == "mine":
        # Private authors can still review and delete their own posts.
        q = (
            db.query(Entry, Profile.handle)
            .join(Profile, Profile.user_id == Entry.author_id)
            .filter(Entry.author_id == uid, Entry.hidden.is_(False), Entry.parent_id.is_(None))
        )
    elif mode == "saved":
        q = q.filter(
            Entry.id.in_(select(Mark.entry_id).where(Mark.user_id == uid, Mark.kind == "save"))
        )
    if before:
        q = q.filter(Entry.id < before)
    rows = q.order_by(Entry.id.desc()).limit(PAGE + 1).all()
    ids = [r.id for r, _ in rows[:PAGE]]
    marks = set(
        db.query(Mark.entry_id, Mark.kind).filter(Mark.user_id == uid, Mark.entry_id.in_(ids))
    )
    likes = dict(
        db.query(Mark.entry_id, func.count())
        .filter(Mark.kind == "like", Mark.entry_id.in_(ids))
        .group_by(Mark.entry_id)
        .all()
    )
    counts = dict(
        entries(db, uid)
        .with_entities(Entry.parent_id, func.count())
        .filter(Entry.parent_id.in_(ids))
        .group_by(Entry.parent_id)
        .all()
    )
    follows = set(
        db.scalars(
            targets(uid, "follow").where(Relation.target.in_([r.author_id for r, _ in rows]))
        )
    )
    items = [
        dict(
            **serialize(r, h, uid),
            liked=(r.id, "like") in marks,
            saved=(r.id, "save") in marks,
            likes=likes.get(r.id, 0),
            comments=counts.get(r.id, 0),
            following=r.author_id in follows,
        )
        for r, h in rows[:PAGE]
    ]
    return dict(
        items=items,
        more=len(rows) > PAGE,
        handle=p.handle if p and p.visible else None,
        moderator=moderator(user),
    )


@router.get("/posts/{eid}/comments")
def comments(eid: int, db: DB, user: Member, before: Cursor = None):
    find(db, user.id, eid, True)
    q = entries(db, user.id).filter(Entry.parent_id == eid)
    if before:
        q = q.filter(Entry.id < before)
    return [serialize(r, h, user.id) for r, h in q.order_by(Entry.id.desc()).limit(20)]


@router.post("/posts/{eid}/comments", status_code=201)
def comment(eid: int, data: Message, db: DB, user: Member):
    publish_allowed(db, user)
    find(db, user.id, eid, True)
    db.add(Entry(author_id=user.id, parent_id=eid, body=data.body))
    commit(db)
    return {"ok": True}


@router.put("/posts/{eid}/marks/{kind}")
def mark(eid: int, kind: Literal["like", "save"], enabled: bool, db: DB, user: Member):
    find(db, user.id, eid, True)
    record = db.get(Mark, (user.id, eid, kind))
    if enabled and not record:
        db.add(Mark(user_id=user.id, entry_id=eid, kind=kind))
    elif not enabled and record:
        db.delete(record)
    commit(db)
    return {"ok": True}


@router.get("/blocked")
def blocked(db: DB, user: Member):
    return list(
        db.scalars(select(Profile.handle).where(Profile.user_id.in_(targets(user.id, "block"))))
    )


@router.put("/people/{handle}/{action}")
def relation(
    handle: str, action: Literal["follow", "unfollow", "block", "unblock"], db: DB, user: Member
):
    q = db.query(Profile).join(User, User.id == Profile.user_id).filter(Profile.handle == handle)
    if action in ("follow", "block"):
        q = q.filter(*accessible(user.id))
    else:
        q = q.filter(Profile.user_id.in_(targets(user.id, action[2:])))
    person = q.first()
    if not person or person.user_id == user.id:
        raise HTTPException(404, "Perfil indisponível.")
    target = person.user_id
    existing = db.get(Relation, (user.id, target))
    if action in ("unfollow", "unblock"):
        if existing and existing.kind == action[2:]:
            db.delete(existing)
    elif action == "block":
        db.query(Relation).filter_by(actor=target, target=user.id, kind="follow").delete()
        db.merge(Relation(actor=user.id, target=target, kind="block"))
    elif not existing:
        db.add(Relation(actor=user.id, target=target, kind="follow"))
    commit(db)
    return {"ok": True}


def remove(db, row):
    if row.parent_id is None:
        children = select(Entry.id).where(Entry.parent_id == row.id)
        db.query(Report).filter(Report.entry_id.in_(children)).update(
            {"resolved": True}, synchronize_session=False
        )
        db.query(Entry).filter(Entry.parent_id == row.id).update(
            {"hidden": True, "body": ""}, synchronize_session=False
        )
        db.query(Mark).filter_by(entry_id=row.id).delete()
    row.hidden = True
    row.body = ""
    row.photo = None
    row.card = None
    db.query(Report).filter_by(entry_id=row.id).update({"resolved": True})


@router.delete("/entries/{eid}")
def delete(eid: int, db: DB, user: Member):
    entry = db.get(Entry, eid)
    if not entry or (
        entry.author_id != user.id
        and (not entry.parent_id or db.get(Entry, entry.parent_id).author_id != user.id)
    ):
        raise HTTPException(404, "Conteúdo indisponível.")
    remove(db, entry)
    commit(db)
    return {"ok": True}


@router.post("/entries/{eid}/report")
def report(eid: int, data: Flag, db: DB, user: Member):
    row = find(db, user.id, eid)
    if row.author_id == user.id:
        raise HTTPException(422, "Não é possível denunciar o próprio conteúdo.")
    db.add(Report(user_id=user.id, entry_id=eid, reason=data.reason))
    commit(db)
    return {"ok": True}


@router.get("/reports")
def reports(db: DB, user: Member):
    if not moderator(user):
        raise HTTPException(403, "Acesso restrito.")
    rows = (
        db.query(Entry, Profile.handle, Report.reason)
        .join(Report, Entry.id == Report.entry_id)
        .join(Profile, Profile.user_id == Entry.author_id)
        .filter(Report.resolved.is_(False))
        .order_by(Report.created_at)
        .limit(30)
    )
    return [dict(**serialize(row, h, user.id), reason=reason) for row, h, reason in rows]


@router.put("/reports/{eid}")
def resolve(eid: int, hide: bool, db: DB, user: Member):
    if not moderator(user):
        raise HTTPException(403, "Acesso restrito.")
    row = (
        db.query(Entry)
        .join(Report, Entry.id == Report.entry_id)
        .filter(Entry.id == eid, Report.resolved.is_(False))
        .first()
    )
    if not row:
        raise HTTPException(404, "Denúncia indisponível.")
    if hide:
        remove(db, row)
    else:
        db.query(Report).filter_by(entry_id=eid).update({"resolved": True})
    commit(db)
    return {"ok": True}
