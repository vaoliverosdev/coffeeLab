"""Run with python -m pytest tests/postgres_concurrency.py against a test PostgreSQL DATABASE_URL."""
import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from backend.services.errors import ServiceError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

from backend.routers import extractions
from backend.routers import stock as stock_routes
from backend.database import Base, engine
from backend.models import Coffee, Extraction, Recipe, Stock, StockMovement, User
from backend.schemas import ExtractionCreate, StockUpdate
from backend.credentials import create_access_token
from usage_limits import check_auth_rate_limit, finish_ai, reserve_ai, usage_summary


@pytest.mark.skipif(engine.dialect.name != "postgresql", reason="Requires PostgreSQL")
def test_parallel_preparations():
    schema = "test_coffee_" + uuid4().hex
    with engine.begin() as conn:
        conn.execute(CreateSchema(schema))
    try:
        isolated = engine.execution_options(schema_translate_map={None: schema})
        Base.metadata.create_all(isolated)
        sessions = sessionmaker(isolated)
        email = "lab@example.com"
        from backend.security import issue_session
        from fastapi import Request, Response
        with sessions.begin() as db:
            db.add(User(id=1, email=email, name="Lab", hashed_password="unused", email_verified=True))
            db.flush()
            db.add(Coffee(id=1, user_id=1, name="A", origin="BR", roastery="Lab"))
            db.flush()
            db.add(Recipe(id=1, user_id=1, coffee_id=1, name="Dose", method="V60",
                          coffee_weight=18, water_weight=300))
            stock = Stock(id=1, coffee_id=1, current_quantity=72)
            db.add(stock)
            db.flush()
            version = stock.updated_at

        with sessions() as db:
            token = issue_session(db, db.get(User, 1), Request({"type":"http","headers":[]}), Response())

        from types import SimpleNamespace

        def race(operation):
            ready = Barrier(4, timeout=20)

            def worker(_):
                with sessions() as db:
                    ready.wait()
                    try:
                        return operation(db)
                    except HTTPException as exc:
                        assert exc.status_code == 429
                        return "blocked"

            with ThreadPoolExecutor(4) as pool:
                return list(pool.map(worker, range(4)))

        attempts = race(lambda db: reserve_ai(db, 1))
        assert attempts.count("blocked") == 3
        with sessions() as db:
            key = next(value for value in attempts if value != "blocked")
            finish_ai(db, key, "answered", {"cost": "0.001", "total_tokens": 456})
            assert usage_summary(db, 1)["used"] == 1
        request = SimpleNamespace(client=SimpleNamespace(host="test"))
        attempts = race(lambda db: check_auth_rate_limit(db, request, "login", limit=2, account=email))
        assert attempts.count("blocked") == 2

        def parallel(keys):
            barrier = Barrier(len(keys), timeout=15)

            def prepare(key):
                with sessions() as db:
                    data = ExtractionCreate(recipe_id=1, operation_id=key, total_time=60)
                    barrier.wait()
                    try:
                        return asyncio.run(extractions.record_extraction(data, token, db)).id
                    except ServiceError as err:
                        assert err.status_code == 409
                        return None

            with ThreadPoolExecutor(len(keys)) as pool:
                return list(pool.map(prepare, keys))

        repeated = parallel([uuid4()] * 3)
        assert repeated[0] and len(set(repeated)) == 1
        with sessions() as db:
            assert db.get(Stock, 1).current_quantity == 54
            with pytest.raises(ServiceError) as exc:
                asyncio.run(stock_routes.modify_stock_entry(
                    1, StockUpdate(current_quantity=90, expected_updated_at=version), token, db))
            assert exc.value.status_code == 409
        results = parallel([uuid4() for _ in range(5)])
        assert results.count(None) == 2
        with sessions() as db:
            assert db.get(Stock, 1).current_quantity == 0
            assert db.query(Extraction).count() == 4
            assert db.query(StockMovement).count() == 4
            assert sum(m.quantity_changed for m in db.query(StockMovement)) == -72

        def purchase(db, key):
            return asyncio.run(stock_routes.register_coffee_purchase(
                stock_id=1, operation_id=key, quantity_added=100, notes="Lote",
                authorization=token, db=db)).current_quantity

        shared = uuid4()
        assert race(lambda db: purchase(db, shared)) == [100] * 4
        assert all(value >= 200 for value in race(lambda db: purchase(db, uuid4())))
        with sessions() as db:
            assert db.get(Stock, 1).current_quantity == 500
            assert db.query(StockMovement).filter_by(action_type="compra").count() == 5
            assert sum(m.quantity_changed for m in db.query(StockMovement)) == 428
        # Four independent sessions submit the same social actions.
        from fastapi import BackgroundTasks
        from backend.routers import community as social

        with sessions.begin() as db:
            db.add(User(id=2, email="reader@example.com", name="Reader",
                        hashed_password="unused", email_verified=True))
            db.flush()
            for uid in (1, 2):
                db.add(social.Profile(user_id=uid, handle=f"coffee_{uid}",
                                      visible=True, bio="", methods=""))
            db.add(social.Entry(id=1, author_id=1, body="V60"))
        assert race(lambda db: social.relation(
            BackgroundTasks(), "coffee_1", "follow", db, db.get(User, 2)
        )) == [{"ok": True}] * 4
        assert race(lambda db: social.mark(
            BackgroundTasks(), 1, "like", True, db, db.get(User, 2)
        )) == [{"ok": True}] * 4
        with sessions() as db:
            assert db.query(social.Mark).count() == db.query(social.Relation).count() == 1
            assert db.query(social.CommunityAlert).count() == 2
            social.delete(1, db, db.get(User, 1))
            assert db.query(social.Mark).count() == 0
            assert db.query(social.CommunityAlert).one().kind == "follow"

        from datetime import datetime, timedelta, timezone
        from backend.services import cold
        from backend.cold_schemas import StartCold, FinishCold
        with sessions.begin() as db:
            db.add(Recipe(id=2, user_id=1, coffee_id=1, name="Gelo", method="Cold Brew",
                          coffee_weight=50, water_weight=500))
        now = datetime.now(timezone.utc)
        plan = StartCold(operation_id=uuid4(), coffee_id=1, recipe_id=2, dose=50, water=500,
                         minutes=720, started_at=now-timedelta(hours=12), style="Concentrado",
                         filtration="Papel", dilution=100)
        key = str(plan.operation_id)
        assert race(lambda db: cold.start(db, 1, plan)["key"]) == [key] * 4
        finish = FinishCold(finished_at=now, filtered=420, dilution=100)
        assert race(lambda db: cold.close(db, 1, key, finish)["status"]) == ["finished"] * 4
        with sessions() as db:
            assert db.get(Stock, 1).current_quantity == 450
            assert db.query(Extraction).filter_by(recipe_id=2).count() == 1
            from backend.services.statistics import statistics
            report = statistics(db, 1, "7", "Cold Brew", "all")
            assert report["totalExtractions"] == 1 and report["cold"]["volume"] == 520
            assert report["water"] == 500 and report["totalConsumption"] == 50
    finally:
        with engine.begin() as conn:
            conn.execute(DropSchema(schema, cascade=True))
