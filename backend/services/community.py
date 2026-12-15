"""Shared visibility, permissions and locking for community reads and writes."""
import os

from sqlalchemy import func, select

from backend.models import (
    BaristaProfile as Profile,
    CommunityEntry as Entry,
    CommunityMark as Mark,
    CommunityRelation as Relation,
    CommunityReport as Report,
    User,
)
from backend.services.errors import ServiceError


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


def lock_members(db, first, second):
    # Stable order for simultaneous follows, blocks and interactions.
    db.execute(
        select(User.id).where(User.id.in_([first, second])).order_by(User.id)
        .with_for_update(key_share=True)
    ).all()


def locked_entry(db, eid):
    # Serialize replies, reports and removal on the root before the comment.
    parent = db.scalar(select(Entry.parent_id).where(Entry.id == eid))
    query = db.query(Entry).populate_existing().with_for_update(key_share=True)
    if parent is not None:
        query.filter(Entry.id == parent).first()
    row = query.filter(Entry.id == eid).first()
    if not row or row.hidden:
        raise ServiceError(404, "Conteúdo indisponível.")
    return row


def interaction(db, uid, eid):
    row = locked_entry(db, eid)
    lock_members(db, uid, row.author_id)
    return find(db, uid, eid, True)


def like_counts(db, uid, ids):
    return dict(
        db.query(Mark.entry_id, func.count())
        .join(User, User.id == Mark.user_id)
        .filter(
            Mark.kind == "like", Mark.entry_id.in_(ids), User.is_active.is_(True),
            Mark.user_id.notin_(targets(uid, "block")),
            Mark.user_id.notin_(select(Relation.actor).where(
                Relation.target == uid, Relation.kind == "block"
            )),
        )
        .group_by(Mark.entry_id)
        .all()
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
        raise ServiceError(404, "Publicação indisponível.")
    if row[0].parent_id is not None:
        find(db, uid, row[0].parent_id, True)
    return row[0]
