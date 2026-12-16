"""Claim due alerts once across workers. The inbox is derived independently."""
import asyncio
from datetime import datetime, timedelta
import logging

from backend.config import utc_now
from backend.database import SessionLocal
from backend.models import ColdBatch
from backend.webpush import deliver


def dispatch():
    with SessionLocal() as db:
        now = utc_now()
        owners = set()
        rows = (db.query(ColdBatch).filter_by(status="active", notified=False)
                .order_by(ColdBatch.user_id, ColdBatch.key).with_for_update())
        for row in rows:
            if row.due_at <= now:
                row.notified = True
                owners.add(row.user_id)
                continue
            updates = row.plan.get("updates", [])
            remaining = [t for t in updates if naive(t) > now]
            if len(remaining) < len(updates):
                latest = naive(updates[len(updates) - len(remaining) - 1])
                row.plan = {**row.plan, "updates": remaining}
                if now - latest < timedelta(minutes=5):
                    owners.add(row.user_id)
        db.commit()
    for uid in owners:
        deliver(uid, "cold")


def naive(value):
    # schedule() serializes UTC instants.
    return datetime.fromisoformat(value).replace(tzinfo=None)


def next_delay():
    with SessionLocal() as db:
        events = []
        for due, plan in db.query(ColdBatch.due_at, ColdBatch.plan).filter_by(status="active", notified=False):
            events.append(due)
            if plan.get("updates"):
                events.append(naive(plan["updates"][0]))
    return 21600 if not events else min(300, max(0, (min(events) - utc_now()).total_seconds()))


async def watch(stop, changed):
    while not stop.is_set():
        changed.clear()
        try:
            delay = await asyncio.to_thread(next_delay)
            if delay <= 0:
                await asyncio.to_thread(dispatch)
                continue
        except Exception:
            logging.getLogger("uvicorn.error").exception("Cold Brew reminder failed")
            delay = 60
        if stop.is_set():
            break
        try:
            await asyncio.wait_for(changed.wait(), timeout=delay)
        except asyncio.TimeoutError:
            pass
