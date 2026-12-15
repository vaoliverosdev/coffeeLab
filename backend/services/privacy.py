"""Data portability and account erasure. Only explicit projections leave the server."""
from base64 import b64encode
import json
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select, or_

from backend.database import Base


def scope(uid):
    t = Base.metadata.tables
    coffee = select(t["cafes"].c.id).where(t["cafes"].c.user_id == uid)
    brew = select(t["extractions"].c.id).where(t["extractions"].c.user_id == uid)
    stock = select(t["stock"].c.id).where(t["stock"].c.coffee_id.in_(coffee))
    recipe = select(t["recipes"].c.id).where(t["recipes"].c.user_id == uid)
    chats = select(t["ai_chat_sessions"].c.id).where(t["ai_chat_sessions"].c.user_id == uid)
    filters = {name: t[name].c.user_id == uid for name in (
        "cafes", "recipes", "extractions", "sensory_logs", "beverages", "barista_profiles",
        "cold_batches", "brew_favorites", "brew_comparisons", "stock_audits",
        "community_marks", "community_reports", "ai_usage", "ai_chat_sessions",
        "device_sessions", "extraction_receipts")}
    filters.update(
        users=t["users"].c.id == uid,
        stock=t["stock"].c.coffee_id.in_(coffee),
        stock_movements=t["stock_movements"].c.stock_id.in_(stock),
        brew_snapshots=t["brew_snapshots"].c.extraction_id.in_(brew),
        stored_images=or_(t["stored_images"].c.avatar_id == uid, t["stored_images"].c.coffee_id.in_(coffee)),
        recipe_links=t["recipe_links"].c.recipe_id.in_(recipe),
        community_entries=t["community_entries"].c.author_id == uid,
        community_relations=t["community_relations"].c.actor == uid,
        community_alerts=t["community_alerts"].c.owner == uid,
        push_devices=t["push_devices"].c.owner == uid,
        ai_chat_messages=t["ai_chat_messages"].c.session_id.in_(chats),
    )
    return filters


def export_rows(db, uid):
    public = {
        "users": "id email name bio avatar_url email_verified password_login_enabled",
        "device_sessions": "label created expires",
        "push_devices": "followers interactions",
        "recipe_links": "recipe_id snapshot",
        "extraction_receipts": "extraction_id deducted",
    }
    yield '{"format":"coffee-lab-1","binary":"base64"'
    for name, condition in scope(uid).items():
        table = Base.metadata.tables[name]
        columns = [table.c[key] for key in public[name].split()] if name in public else list(table.c)
        yield ',"' + name + '":['
        query = select(*columns).where(condition).execution_options(yield_per=8)
        for index, row in enumerate(db.execute(query).mappings()):
            data = {k: b64encode(v).decode("ascii") if isinstance(v, bytes) else v for k,v in row.items()}
            yield ("," if index else "") + json.dumps(jsonable_encoder(data), ensure_ascii=False)
        yield "]"
    yield "}"


def erase(db, uid):
    # Explicit child-first cleanup also supports SQLite with FK enforcement disabled.
    filters = scope(uid)
    t = Base.metadata.tables
    entries = t["community_entries"]
    own = select(entries.c.id).where(entries.c.author_id == uid)
    thread = or_(entries.c.author_id == uid, entries.c.parent_id.in_(own))
    removed = select(entries.c.id).where(thread)
    filters["community_entries"] = thread
    filters["community_relations"] |= t["community_relations"].c.target == uid
    alerts = t["community_alerts"].c
    filters["community_alerts"] |= or_(alerts.actor == uid, alerts.entry.in_(removed))
    for name in ("community_marks", "community_reports"):
        filters[name] |= t[name].c.entry_id.in_(removed)
    for table in reversed(Base.metadata.sorted_tables):
        if table.name in filters:
            db.execute(table.delete().where(filters[table.name]))
    db.commit()
