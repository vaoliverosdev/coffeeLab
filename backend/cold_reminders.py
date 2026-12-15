"""Claim due alerts once across workers. The inbox is derived independently."""
import asyncio
import logging

from backend.config import utc_now
from backend.database import SessionLocal
from backend.models import ColdBatch
from backend.webpush import deliver


def dispatch():
    with SessionLocal() as db:
        pending = db.query(ColdBatch).filter(
            ColdBatch.status == "active", ColdBatch.notified.is_(False),
            ColdBatch.due_at <= utc_now(),
        )
        owners = pending.with_entities(ColdBatch.user_id).distinct().limit(50).all()
        for (uid,) in owners:
            query = pending.filter_by(user_id=uid)
            claimed = query.update({ColdBatch.notified: True}, synchronize_session=False)
            db.commit()
            if claimed:
                deliver(uid, "cold")


def next_delay():
    with SessionLocal() as db:
        due = (db.query(ColdBatch.due_at)
               .filter(ColdBatch.status == "active", ColdBatch.notified.is_(False))
               .order_by(ColdBatch.due_at).limit(1).scalar())
    # Reconcile infrequently for deployments with multiple workers.
    return 21600 if due is None else min(21600, max(0, (due - utc_now()).total_seconds()))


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
