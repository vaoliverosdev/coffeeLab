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


async def watch(stop):
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), 60)
        except asyncio.TimeoutError:
            try:
                await asyncio.to_thread(dispatch)
            except Exception:
                logging.getLogger("uvicorn.error").exception("Cold Brew reminder failed")
