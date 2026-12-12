"""Shared counters and provider usage. Timestamps are naive UTC, as in core."""
from datetime import timedelta
from decimal import Decimal, InvalidOperation
import hashlib
import hmac
from math import ceil

from fastapi import HTTPException
from sqlalchemy import Column, DateTime, ForeignKey, Index, Integer, Numeric, String, func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from backend.database import Base
from backend.models import User
from backend.config import get_settings, utc_now


class AuthWindow(Base):
    __tablename__ = "auth_windows"
    key = Column(String(64), primary_key=True)
    attempts = Column(Integer, nullable=False)
    expires = Column(DateTime, nullable=False, index=True)


class AIUsage(Base):
    __tablename__ = "ai_usage"
    __table_args__ = (Index("ix_ai_user_time", "user_id", "started"),)
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    started = Column(DateTime, nullable=False)
    status = Column(String(16), nullable=False)
    tokens = Column(Integer)
    credits = Column(Numeric(24, 12))


def limited(message, seconds):
    return HTTPException(429, message, headers={"Retry-After": str(max(1, ceil(seconds)))})


def check_auth_rate_limit(db, request, scope, limit=8, minutes=15, account=None):
    """Atomic fixed windows shared by workers. Call before any business writes."""
    now = utc_now()
    deadline = now + timedelta(minutes=minutes)
    ip = request.client.host if request.client else "unknown"
    keys = [("ip", ip)]
    if account is not None:
        keys.append(("account", str(account).strip().lower()))
    insert = pg_insert if db.get_bind().dialect.name == "postgresql" else sqlite_insert
    db.query(AuthWindow).filter(AuthWindow.expires <= now).delete(synchronize_session=False)
    for kind, identifier in keys:
        key = hmac.new(get_settings().secret_key.encode(),
                       f"{scope}:{kind}:{identifier}".encode(), hashlib.sha256).hexdigest()
        stmt = insert(AuthWindow).values(key=key, attempts=1, expires=deadline)
        stmt = stmt.on_conflict_do_update(index_elements=[AuthWindow.key],
                                          set_={"attempts": AuthWindow.attempts + 1},
                                          where=AuthWindow.attempts < limit)
        # psycopg can report rowcount=-1 even when ON CONFLICT skips the update.
        if db.execute(stmt.returning(AuthWindow.attempts)).scalar_one_or_none() is None:
            expires = db.get(AuthWindow, key).expires
            db.commit()
            raise limited("Muitas tentativas. Aguarde antes de tentar novamente.",
                          (expires - now).total_seconds())
    db.commit()


def midnight(now):
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def usage_summary(db, uid):
    now = utc_now()
    start = midnight(now)
    cfg = get_settings()
    rows = db.query(AIUsage).filter(AIUsage.user_id == uid, AIUsage.started >= start)
    count, tokens, credits, known = rows.with_entities(
        func.count(AIUsage.id), func.sum(AIUsage.tokens), func.sum(AIUsage.credits),
        func.count(AIUsage.credits)).one()
    return dict(used=count, daily_limit=cfg.ai_daily_limit, minute_limit=cfg.ai_minute_limit,
                remaining=max(0, cfg.ai_daily_limit - count), tokens=tokens or 0,
                credits=str(credits or 0), unknown_cost=count - known,
                credit_limit=str(cfg.ai_daily_credit_limit) if cfg.ai_daily_credit_limit else None,
                resets_at=(start + timedelta(days=1)).isoformat() + "Z")


def reserve_ai(db, uid):
    # Lock just this account in PostgreSQL. In SQLite the insert takes the write lock.
    db.query(User.id).filter(User.id == uid).with_for_update().one()
    now = utc_now()
    cfg = get_settings()
    record = AIUsage(user_id=uid, started=now, status="pending")
    db.add(record)
    db.flush()
    rows = db.query(AIUsage).filter(AIUsage.user_id == uid, AIUsage.id != record.id)
    day = midnight(now)
    count, cost = rows.filter(AIUsage.started >= day).with_entities(
        func.count(AIUsage.id), func.sum(AIUsage.credits)).one()
    wait = (day + timedelta(days=1) - now).total_seconds()
    error = None
    if count >= cfg.ai_daily_limit:
        error = limited("Limite diário do Barista atingido.", wait)
    elif cfg.ai_daily_credit_limit and (cost or 0) >= cfg.ai_daily_credit_limit:
        error = limited("Limite diário de créditos atingido.", wait)
    elif rows.filter(AIUsage.status == "pending", AIUsage.started > now - timedelta(seconds=90)).first():
        error = limited("Já há uma consulta em andamento.", 5)
    else:
        recent = rows.filter(AIUsage.started > now - timedelta(minutes=1))
        hits, oldest = recent.with_entities(func.count(AIUsage.id), func.min(AIUsage.started)).one()
        if hits >= cfg.ai_minute_limit:
            error = limited("Limite de consultas por minuto atingido.", 60 - (now - oldest).total_seconds())
    if error:
        db.rollback()
        raise error
    key = record.id
    db.commit()
    return key


def finish_ai(db, key, status, usage):
    usage = usage if isinstance(usage, dict) else {}
    tokens = usage.get("total_tokens")
    if type(tokens) is not int or not 0 <= tokens < 2**31:
        tokens = None
    try:
        cost = Decimal(str(usage.get("cost")))
        if not cost.is_finite() or not 0 <= cost < 10**11:
            cost = None
    except InvalidOperation:
        cost = None
    db.query(AIUsage).filter_by(id=key).update(dict(status=status, credits=cost, tokens=tokens))
    db.commit()
