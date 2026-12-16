import os
import tempfile
from uuid import uuid4
from pathlib import Path

os.environ["APP_ENV"] = "development"
os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.gettempdir()}/coffee_lab_pytest.db"
os.environ["SECRET_KEY"] = "test-secret-key-with-at-least-thirty-two-chars"
os.environ["PUBLIC_BASE_URL"] = "http://testserver"
os.environ["ALLOWED_ORIGINS"] = "http://testserver"
os.environ["SMTP_HOST"] = ""
os.environ["SMTP_USERNAME"] = ""
os.environ["SMTP_PASSWORD"] = ""
os.environ["SMTP_FROM_EMAIL"] = ""
os.environ["GOOGLE_CLIENT_ID"] = ""

from fastapi.testclient import TestClient

from backend.config import get_settings, validate_runtime_settings
from backend.database import Base, engine
from main import app
from usage_limits import AuthWindow

TEST_DB_PATH = Path(tempfile.gettempdir()) / "coffee_lab_pytest.db"


def setup_module():
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())


def teardown_module():
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()


def unique_email(prefix):
    return f"{prefix}-{next(unique_email.counter)}@example.com"


unique_email.counter = iter(range(1, 1000))


def register_verify_login(client, prefix="user"):
    email = unique_email(prefix)
    password = "StrongPass42"

    created = client.post(
        "/api/auth/register",
        json={"email": email, "password": password, "name": f"{prefix.title()} Barista"},
    )
    assert created.status_code == 200
    token = created.json()["dev_verification_url"].split("token=", 1)[1]

    verified = client.post("/api/auth/verify-email", json={"token": token})
    assert verified.status_code == 200

    logged = client.post("/api/auth/login", json={"email": email, "password": password})
    assert logged.status_code == 200
    auth_token = logged.json()["access_token"]
    return {"Authorization": f"Bearer {auth_token}"}, logged.json()["user"]


def coffee_payload(name="Bourbon Amarelo"):
    return {
        "name": name,
        "roastery": "Torra Laboratorio",
        "origin": "Mantiqueira",
        "region": "Sul de Minas",
        "variety": "Bourbon",
        "process": "Natural",
        "roast_level": "Media",
        "sensory_notes": "mel, frutas amarelas, chocolate",
        "sca_score": 86.5,
    }


def recipe_payload(coffee_id, name="V60 claro"):
    return {
        "coffee_id": coffee_id,
        "name": name,
        "method": "V60",
        "coffee_weight": 15,
        "water_weight": 240,
        "grind_size": "Media fina",
        "water_temp": 94,
        "description": "Receita base para cafes doces.",
        "steps": ["Bloom de 40s", "Duas despejadas circulares"],
    }


def test_authentication_flow_and_google_config_message():
    with TestClient(app) as client:
        weak = client.post(
            "/api/auth/register",
            json={"email": unique_email("weak"), "password": "12345678", "name": "Teste"},
        )
        assert weak.status_code == 422

        email = unique_email("pending")
        created = client.post(
            "/api/auth/register",
            json={"email": email, "password": "StrongPass42", "name": "Pending Barista"},
        )
        assert created.status_code == 200

        blocked = client.post("/api/auth/login", json={"email": email, "password": "StrongPass42"})
        assert blocked.status_code == 403

        token = created.json()["dev_verification_url"].split("token=", 1)[1]
        assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 200

        wrong = client.post("/api/auth/login", json={"email": email, "password": "WrongPass42"})
        assert wrong.status_code == 401

        logged = client.post("/api/auth/login", json={"email": email, "password": "StrongPass42"})
        assert logged.status_code == 200
        assert logged.json()["user"]["email"] == email

        google_config = client.get("/api/auth/config").json()
        assert google_config["google_enabled"] is False
        assert "GOOGLE_CLIENT_ID" in google_config["google_status_message"]


def test_crud_validation_and_user_isolation():
    with TestClient(app) as client:
        headers_a, _ = register_verify_login(client, "alice")
        headers_b, _ = register_verify_login(client, "bruno")

        invalid = client.post("/api/coffees", headers=headers_a, json={**coffee_payload(), "sca_score": 101})
        assert invalid.status_code == 422

        created = client.post("/api/coffees", headers=headers_a, json=coffee_payload("Geisha Floral"))
        assert created.status_code == 200
        coffee_id = created.json()["id"]

        stock = client.get("/api/stock", headers=headers_a)
        assert stock.status_code == 200
        assert stock.json()[0]["coffee_id"] == coffee_id
        stock_id = stock.json()[0]["id"]

        updated_stock = client.put(
            f"/api/stock/{stock_id}",
            headers=headers_a,
            json={"current_quantity": 250, "min_quantity": 60, "is_opened": True},
        )
        assert updated_stock.status_code == 200

        assert client.get("/api/coffees", headers=headers_b).json() == []
        assert client.put(f"/api/coffees/{coffee_id}", headers=headers_b, json={"name": "Invasao"}).status_code == 404
        assert client.put(f"/api/stock/{stock_id}", headers=headers_b, json={"current_quantity": 999}).status_code == 404

        recipe = client.post("/api/recipes", headers=headers_a, json=recipe_payload(coffee_id))
        assert recipe.status_code == 201
        recipe_id = recipe.json()["id"]

        recipe_with_other_user_coffee = client.post("/api/recipes", headers=headers_b, json=recipe_payload(coffee_id, "Receita indevida"))
        assert recipe_with_other_user_coffee.status_code == 400

        own_recipe = client.post("/api/recipes", headers=headers_b, json=recipe_payload(None, "Receita livre"))
        assert own_recipe.status_code == 201
        assert client.put(f"/api/recipes/{own_recipe.json()['id']}", headers=headers_b, json={"coffee_id": coffee_id}).status_code == 400

        extraction = client.post(
            "/api/extractions",
            headers=headers_a,
            json={"recipe_id": recipe_id, "total_time": 180, "rating": 5, "notes": "Doce e limpa"},
        )
        assert extraction.status_code == 200
        extraction_id = extraction.json()["id"]
        assert extraction.json()["coffee_weight"] == 15 and extraction.json()["has_snapshot"]
        # Simulate a pre-014 entry with neither receipt nor snapshot.
        from backend.models import BrewSnapshot
        with engine.begin() as conn:
            conn.execute(BrewSnapshot.__table__.delete().where(BrewSnapshot.extraction_id == extraction_id))
        legacy = client.get(f"/api/extractions/{extraction_id}/repeat", headers=headers_a).json()
        assert legacy["recorded"] is False and legacy["dose"] == 15
        assert extraction.json()["coffee_id"] == coffee_id

        assert client.post("/api/extractions", headers=headers_b, json={"coffee_id": coffee_id, "total_time": 120}).status_code == 400
        assert client.post("/api/extractions", headers=headers_b, json={"recipe_id": recipe_id, "total_time": 120}).status_code == 400

        sensory = client.post(
            "/api/sensory-logs",
            headers=headers_a,
            json={"coffee_id": coffee_id, "extraction_id": extraction_id, "aroma_score": 8, "comments": "Muito floral"},
        )
        assert sensory.status_code == 200

        assert client.post("/api/sensory-logs", headers=headers_b, json={"coffee_id": coffee_id}).status_code == 400
        assert client.post("/api/sensory-logs", headers=headers_b, json={"extraction_id": extraction_id}).status_code == 400


def test_frontend_has_xss_escape_guards():
    app_js = "\n".join(path.read_text(encoding="utf-8") for path in Path("static/js").rglob("*.js"))

    assert "function escapeHTML" in app_js
    assert "${escapeHTML(c.name)}" in app_js
    assert "${escapeHTML(r.name)}" in app_js
    assert "${escapeHTML(b.name)}" in app_js
    assert "${escapeHTML(item.title)}" in app_js
    assert "${c.name}" not in app_js
    assert "${r.name}" not in app_js
    assert "${b.name}" not in app_js


def test_pwa_shell_and_production_config_guards(monkeypatch):
    manifest = Path("static/manifest.json").read_text(encoding="utf-8")
    sw = Path("sw.js").read_text(encoding="utf-8")

    assert '"display": "standalone"' in manifest
    with TestClient(app) as client:
        response = client.get("/static/manifest.json")
        assert response.headers["content-type"].startswith("application/manifest+json")
        assert response.headers["cache-control"] == "no-cache"
        icons = response.json()["icons"]
        assert {icon["purpose"] for icon in icons} == {"any", "maskable"}
        for url in ["/favicon.ico", *(icon["src"] for icon in icons)]:
            image = client.get(url)
            assert image.headers["content-type"] == "image/png"
            assert image.content.startswith(b"\x89PNG")
    assert "coffee-lab-v18.55" in sw
    assert 'url.pathname.startsWith("/api/")' in sw

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("DATABASE_URL", "sqlite:///./prod.db")
    monkeypatch.setenv("SECRET_KEY", "short")
    monkeypatch.setenv("PUBLIC_BASE_URL", "http://localhost:8000")
    monkeypatch.setenv("ALLOWED_ORIGINS", "*")
    get_settings.cache_clear()
    try:
        try:
            validate_runtime_settings()
        except RuntimeError as exc:
            message = str(exc)
            assert "SECRET_KEY" in message
            assert "ALLOWED_ORIGINS" in message
            assert "PUBLIC_BASE_URL" in message
            assert "DATABASE_URL" in message
        else:
            raise AssertionError("production config validation should fail")
    finally:
        monkeypatch.setenv("APP_ENV", "development")
        get_settings.cache_clear()


def test_extraction_stock_transaction():
    from uuid import uuid4
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        headers, _ = register_verify_login(client, "dose")
        client.headers.update(headers)
        a, b = [client.post("/api/coffees", json=coffee_payload(name)).json()["id"]
                for name in ("Bourbon", "Geisha")]
        stocks = {s["coffee_id"]: s["id"] for s in client.get("/api/stock").json()}
        path = f"/api/stock/{stocks[b]}"
        recipe = client.post("/api/recipes", json=recipe_payload(a)).json()
        data = dict(recipe_id=recipe["id"], coffee_id=b, total_time=60, operation_id=str(uuid4()))
        url = "/api/extractions"
        assert client.put(path, json={"current_quantity": 5}).is_success
        assert client.post(url, json=data).status_code == 409
        assert client.get(url).json() == []
        assert not any(s["is_opened"] for s in client.get("/api/stock").json())
        assert client.put(path, json={"current_quantity": None}).status_code == 422
        assert client.put(path, json={"current_quantity": 15}).is_success
        version = next(s["updated_at"] for s in client.get("/api/stock").json() if s["coffee_id"] == b)
        first = client.post(url, json=data)
        assert first.status_code == 200
        assert first.json()["stock_deducted"] == 15
        assert client.post(url, json=data).json()["id"] == first.json()["id"]
        assert client.post(url, json={**data, "total_time": 61}).status_code == 409
        assert len(client.get(url).json()) == 1
        assert all(s["current_quantity"] == 0 for s in client.get("/api/stock").json())
        assert {s["coffee_id"] for s in client.get("/api/stock").json() if s["is_opened"]} == {b}
        stale = client.put(path, json={"expected_updated_at": version, "current_quantity": 99})
        assert stale.status_code == 409
        history = client.get(path + "/movements").json()
        assert history[0]["extraction_id"] == first.json()["id"]
        assert (history[0]["before_g"], history[0]["after_g"]) == (15, 0)
        purchase = path + "/refill"
        params = dict(quantity_added=250, operation_id=str(uuid4()), notes="Lote A")
        assert client.post(purchase, params=params).json()["current_quantity"] == 250
        assert client.post(purchase, params=params).json()["current_quantity"] == 250
        assert client.post(purchase, params={**params,"quantity_added":300}).status_code == 409
        assert client.post(purchase, params={**params,"operation_id":str(uuid4())}).json()["current_quantity"] == 500
        purchases = [m for m in client.get(path + "/movements").json() if m["action_type"] == "compra"]
        assert [(m["before_g"], m["after_g"]) for m in purchases] == [(250,500),(0,250)]
        assert [m["quantity_changed"] for m in history if m["action_type"] == "consumo"] == [-15]
        assert client.post(url, json={"total_time": 30}).json()["stock_deducted"] == 0


def test_private_images_persist_and_replace():
    from io import BytesIO

    from PIL import Image

    from backend.database import SessionLocal
    from backend.models import StoredImage

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    buf = BytesIO()
    metadata = Image.Exif()
    metadata[270] = "private description"
    metadata[274] = 6
    Image.new("RGB", (1600, 800), "brown").save(buf, "JPEG", exif=metadata)
    files = {"file": ("photo.jpg", buf.getvalue(), "image/jpeg")}
    with TestClient(app) as client:
        owner, _ = register_verify_login(client, "photo")
        other, _ = register_verify_login(client, "viewer")
        coffee = client.post("/api/coffees", headers=owner, json=coffee_payload()).json()
        endpoint = f"/api/coffees/{coffee['id']}/photo"
        assert client.post(endpoint, headers=other, files=files).status_code == 404
        avatar = client.post("/api/auth/me/avatar", headers=owner, files=files).json()["avatar_url"]
        photo = client.post(endpoint, headers=owner, files=files).json()["photo_url"]

    engine.dispose()
    with TestClient(app) as client:
        for url, size in [(avatar, (256, 512)), (photo, (640, 1280))]:
            assert url.startswith("/api/images/")
            assert client.get(url).status_code == 401
            assert client.get(url, headers=other).status_code == 404
            response = client.get(url, headers=owner)
            assert response.headers["content-type"] == "image/webp"
            assert "no-store" in response.headers["cache-control"]
            with Image.open(BytesIO(response.content)) as image:
                assert image.size == size
                assert not image.getexif()
        for bad in [b"invalid", b"a" * (5 * 1024 * 1024 + 1)]:
            assert client.post(endpoint, headers=owner,
                               files={"file": ("photo.jpg", bad, "image/jpeg")}).status_code == 400
            assert client.get(photo, headers=owner).is_success
        fresh = client.post(endpoint, headers=owner, files=files).json()["photo_url"]
        assert client.get(photo, headers=owner).status_code == 404
        assert client.get(fresh, headers=owner).is_success
        assert client.delete(endpoint.removesuffix("/photo"), headers=owner).is_success
        with SessionLocal() as db:
            assert db.query(StoredImage).filter_by(coffee_id=coffee["id"]).count() == 0
        assert client.get(avatar, headers=owner).is_success


def test_import_legacy_avatar(tmp_path):
    from PIL import Image

    from backend.database import SessionLocal
    from backend.models import User
    from import_images import import_images

    with SessionLocal.begin() as db:
        user = User(email="backup@example.com", name="Backup", hashed_password="unused")
        db.add(user)
        db.flush()
        name = f"user_{user.id}_0123456789abcdef.jpg"
        user.avatar_url = f"/static/uploads/avatars/{name}"
    assert import_images(tmp_path, True)["missing"] == 1
    folder = tmp_path / "avatars"
    folder.mkdir()
    Image.new("RGB", (30, 30)).save(folder / name)
    assert import_images(tmp_path)["available"] == 1
    assert import_images(tmp_path, True)["imported"] == 1
    assert import_images(tmp_path, True)["imported"] == 0


def test_session_revocation():
    from backend.credentials import create_access_token
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        first, user = register_verify_login(client, "sessions")
        other, _ = register_verify_login(client, "unrelated")
        email = user["email"]
        me = "/api/auth/me"

        def bearer(response):
            assert response.status_code == 200
            return {"Authorization": "Bearer " + response.json()["access_token"]}

        def login(password):
            return bearer(client.post("/api/auth/login", json={"email": email, "password": password}))

        def status(headers):
            return client.get(me, headers=headers).status_code

        legacy = {"Authorization": "Bearer " + create_access_token({"sub": email})}
        second = login("StrongPass42")
        assert first != second and status(legacy) == 401
        change = {"current_password": "wrong", "new_password": "BetterPass42"}
        assert client.put(me + "/password", headers=first, json=change).status_code == 400
        assert status(second) == 200
        change["current_password"] = "StrongPass42"
        renewed = bearer(client.put(me + "/password", headers=first, json=change))
        assert status(renewed) == status(other) == 200
        assert all(status(h) == 401 for h in (first, second, legacy))
        third = login("BetterPass42")
        result = client.post("/api/auth/recover", json={"email": email}).json()
        reset = {"token": result["dev_reset_url"].split("token=")[1], "password": "FreshPass23"}
        assert client.post("/api/auth/reset-password", json=reset).status_code == 200
        assert client.post("/api/auth/reset-password", json=reset).status_code == 400
        assert status(renewed) == status(third) == 401
        one, two = login("FreshPass23"), login("FreshPass23")
        assert client.post("/api/auth/logout-all", headers=one).status_code == 200
        assert status(one) == status(two) == 401
        assert status(other) == status(login("FreshPass23")) == 200


def test_shared_auth_limits():
    from datetime import timedelta
    from types import SimpleNamespace

    import pytest
    from fastapi import HTTPException

    from backend.config import utc_now
    from backend.database import SessionLocal
    from usage_limits import check_auth_rate_limit

    def attempt(ip, account):
        request = SimpleNamespace(client=SimpleNamespace(host=ip))
        with SessionLocal() as db:
            check_auth_rate_limit(db, request, "test-window", limit=1, account=account)

    attempt("origin1", "Test@example.com")
    for ip, email in [("origin2", "test@example.com"), ("origin1", "other@example.com")]:
        with pytest.raises(HTTPException) as caught:
            attempt(ip, email)
        assert caught.value.status_code == 429
        assert int(caught.value.headers["Retry-After"]) > 0
    with SessionLocal.begin() as db:
        db.query(AuthWindow).update({"expires": utc_now() - timedelta(seconds=1)})
    attempt("origin1", "test@example.com")


def test_barista_quotas_costs_and_outages(monkeypatch):
    from decimal import Decimal

    import httpx

    from backend.database import SessionLocal
    from usage_limits import AIUsage

    cfg = get_settings()
    monkeypatch.setattr(cfg, "openrouter_api_key", None)
    monkeypatch.setattr(cfg, "ai_daily_limit", 10)
    monkeypatch.setattr(cfg, "ai_minute_limit", 10)
    monkeypatch.setattr(cfg, "ai_daily_credit_limit", None)
    replies = [
        httpx.ReadTimeout("private"),
        httpx.Response(429, headers={"Retry-After": "12"}, text="private"),
        httpx.Response(503, text="private"),
        httpx.Response(200, text="not json"),
        httpx.Response(200, json={"choices": [{"message": {"content": "Teste 1"}}],
                                  "usage": {"cost": 0.00231, "total_tokens": 73}}),
        httpx.Response(200, json={"choices": [{"message": {"content": "Teste 2"}}]}),
    ]

    async def fake_post(self, url, json, headers):
        assert json["messages"][-1]["content"] == "Teste"
        response = replies.pop(0)
        if isinstance(response, Exception):
            raise response
        return response

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    with TestClient(app) as client:
        a, user = register_verify_login(client, "barista")
        b, _ = register_verify_login(client, "second")
        def send():
            return client.post("/api/ai/chat", headers=a, json={"message": "Teste"})
        def usage(headers):
            return client.get("/api/ai/usage", headers=headers).json()
        assert client.get("/api/ai/usage").status_code == 401
        assert send().status_code == 503
        assert usage(a)["used"] == 0
        monkeypatch.setattr(cfg, "openrouter_api_key", "mock")
        for code in (504, 503, 503, 502):
            response = send()
            assert response.status_code == code and "private" not in response.text
        assert client.get("/api/ai/sessions", headers=a).json() == []
        result = send().json()
        assert result["response"] == "Teste 1"
        monkeypatch.setattr(cfg, "ai_daily_credit_limit", Decimal("0.002"))
        assert send().status_code == 429
        monkeypatch.setattr(cfg, "ai_daily_credit_limit", None)
        assert send().status_code == 200
        assert client.delete(f"/api/ai/sessions/{result['session_id']}", headers=a).is_success
        info = usage(a)
        assert info["used"] == 6 and info["tokens"] == 73 and info["unknown_cost"] == 5
        assert Decimal(info["credits"]) == Decimal("0.00231")
        assert usage(b)["used"] == 0
        monkeypatch.setattr(cfg, "ai_minute_limit", 6)
        assert send().status_code == 429
        monkeypatch.setattr(cfg, "ai_minute_limit", 10)
        monkeypatch.setattr(cfg, "ai_daily_limit", 6)
        assert send().status_code == 429
        with SessionLocal() as db:
            assert db.query(AIUsage).filter_by(user_id=user["id"]).count() == 6
        assert not replies


def test_brasilia_calendar_boundaries():
    from datetime import date, datetime
    from backend.calendar_days import brew_day, midnight_utc

    assert brew_day(datetime(2027, 1, 1, 1)) == date(2026, 12, 31)
    assert brew_day(datetime(2027, 1, 1, 2, 59, 59)) == date(2026, 12, 31)
    assert midnight_utc(date(2027, 1, 1)) == datetime(2027, 1, 1, 3)
    assert brew_day(datetime(2027, 1, 1, 3)) == date(2027, 1, 1)


def test_dashboard_and_history_pages(monkeypatch):
    from sqlalchemy import event

    with TestClient(app) as client:
        headers, _ = register_verify_login(client, "timeline")
        other, _ = register_verify_login(client, "separate")
        for name in ["Bourbon", "Catuai", "Arara"]:
            coffee = client.post("/api/coffees", headers=headers, json=coffee_payload(name)).json()
            assert client.post("/api/extractions", headers=headers, json={"coffee_id": coffee["id"], "total_time": 120}).status_code == 200
        summary = client.get("/api/dashboard", headers=headers)
        assert "app;dur=" in summary.headers["server-timing"]
        assert summary.json()["today"] == summary.json()["coffees"] == 3
        assert summary.json()["favorite"] is None
        assert summary.json()["sensory"] == {}
        assert summary.json()["alert_count"] == 3
        assert len(summary.json()["alerts"]) == 3
        log = client.post("/api/sensory-logs", headers=headers,
                          json={"coffee_id":coffee["id"],"aroma_score":9,"body_score":6})
        assert log.is_success
        stats = client.get("/api/dashboard",headers=headers).json()["sensory"]
        assert stats["current"]["aroma"] == 9 and stats["current"]["count"] == 1
        assert client.get("/api/dashboard",headers=other).json()["sensory"] == {}
        chosen = client.put(f"/api/coffees/{coffee['id']}", headers=headers, json={"is_favorite": True})
        assert chosen.is_success
        assert client.get("/api/dashboard", headers=headers).json()["favorite"] == coffee["name"]
        assert len(summary.json()["week"])==7
        assert summary.json()["week"][-1]["count"]==3
        assert len(summary.json()["recent"])==3
        assert not client.get("/api/dashboard",headers=other).json()["recent"]
        assert client.get("/api/dashboard", headers=other).json()["today"] == 0
        statements = []
        def capture(conn, cursor, sql, *args):
            statements.append(sql)
        event.listen(engine, "before_cursor_execute", capture)
        try:
            first = client.get("/api/extractions?limit=2", headers=headers).json()
        finally:
            event.remove(engine, "before_cursor_execute", capture)
        assert len(statements) == 2
        last = client.get("/api/extractions?limit=2&offset=2", headers=headers).json()
        assert len(first) == 2 and len(last) == 1
        assert first + last == client.get("/api/extractions", headers=headers).json()
        assert client.get("/api/extractions?limit=101", headers=headers).status_code == 422
        from datetime import datetime
        from backend.database import SessionLocal
        from backend.models import Extraction

        assert all(s["is_opened"] for s in client.get("/api/stock", headers=headers).json())
        with SessionLocal.begin() as db:
            for row, hour in zip(first + last, (1, 2, 3)):
                db.get(Extraction, row["id"]).extraction_date = datetime(2027, 1, 1, hour)
        monkeypatch.setattr("backend.routers.dashboard.utc_now", lambda: datetime(2027, 1, 1, 4))
        summary = client.get("/api/dashboard", headers=headers).json()
        assert summary["today"] == 1
        assert [day["count"] for day in summary["week"][-2:]] == [2, 1]
        evening = client.get("/api/history?start=2026-12-31&end=2026-12-31", headers=headers)
        assert len(evening.json()["items"]) == 2
        monkeypatch.setattr("backend.services.statistics.utc_now", lambda: datetime(2027, 1, 1, 4))
        assert client.get("/api/stats?period=year", headers=headers).json()["totalExtractions"] == 1
        assert client.get("/api/stats?period=7", headers=headers).json()["countsByDay"]["2026-12-31"] == 2
        monkeypatch.setattr("backend.routers.history.PAGE", 2)
        url = "/api/history"
        for order in ("recent", "oldest", "best"):
            page = client.get(url, headers=headers, params=dict(order=order)).json()
            params = dict(order=order, cursor=page["next_cursor"])
            tail = client.get(url, headers=headers, params=params).json()
            assert len(tail["items"]) == 1 and tail["next_cursor"] is None
            assert len({x["id"] for x in page["items"] + tail["items"]}) == 3
            assert not client.get(url, headers=other, params=params).json()["items"]
        cursor = client.get(url, headers=headers).json()["next_cursor"]
        with SessionLocal.begin() as db:
            db.add(Extraction(user_id=first[0]["user_id"],
                              total_time=100, extraction_date=datetime(2027, 1, 1, 5)))
        tail = client.get(url, headers=headers, params=dict(cursor=cursor)).json()
        assert len(tail["items"]) == 1
        assert client.get(url+"?cursor=invalid", headers=headers).status_code == 422


def test_unexpected_api_failure_does_not_echo_internal_data(monkeypatch):
    from backend.services import dashboard

    def broken(*args):
        raise RuntimeError("private debugging information")

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app, raise_server_exceptions=False) as client:
        auth, _ = register_verify_login(client, "unexpected")
        monkeypatch.setattr(dashboard, "dashboard", broken)
        response = client.get("/api/v1/dashboard", headers=auth)
        assert response.status_code == 500
        assert response.json()["code"] == "internal_error"
        assert "private debugging" not in response.text


def test_versioned_api_contract():
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "contract")
        schema = client.get("/api/v1/openapi.json").json()
        assert "/api/v1/extractions" in schema["paths"]
        assert "/api/extractions" in client.get("/openapi.json").json()["paths"]
        for prefix in ("/api", "/api/v1"):
            assert client.get(prefix + "/dashboard").status_code == 401
            assert client.get(prefix + "/missing").json()["code"] == "not_found"
            response = client.get(prefix + "/stock", headers=auth)
            assert response.json() == [] and response.headers["API-Version"] == "v1"
            missing = client.get(prefix + "/extractions/999999/repeat", headers=auth)
            assert missing.status_code == 404 and missing.json()["code"] == "not_found"
            invalid = client.post(prefix + "/extractions", headers=auth, json={"total_time":"bad-value"})
            assert invalid.status_code == 422 and "bad-value" not in invalid.text
            assert invalid.json()["detail"][0]["loc"][-1] == "total_time"
        assert client.get("/api/v2/dashboard", headers=auth).status_code == 404
        body = {"operation_id":str(uuid4()), "total_time":60}
        saved = client.post("/api/v1/extractions", headers=auth, json=body).json()
        assert client.post("/api/extractions", headers=auth, json=body).json()["id"] == saved["id"]
        assert len(client.get("/api/v1/extractions", headers=auth).json()) == 1


def test_cold_batches_and_filtration(monkeypatch):
    from datetime import datetime, timezone, timedelta
    from backend import cold_reminders

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        actual_delay = cold_reminders.next_delay
        monkeypatch.setattr(cold_reminders, "next_delay", lambda: 21600)
        a,_ = register_verify_login(client,"iced")
        b,_ = register_verify_login(client,"othericed")
        coffee = client.post("/api/coffees",headers=a,json=coffee_payload()).json()["id"]
        stock = client.get("/api/stock",headers=a).json()[0]["id"]
        client.put(f"/api/stock/{stock}",headers=a,json={"current_quantity":110})
        recipe = client.post("/api/recipes",headers=a,json=dict(recipe_payload(None),method="Cold Brew")).json()["id"]
        now = datetime.now(timezone.utc)
        data = dict(operation_id=str(uuid4()), recipe_id=recipe, coffee_id=coffee, dose=50,
                    water=500, minutes=720, style="Concentrado", filtration="Papel",
                    started_at=(now-timedelta(hours=13)).isoformat(), dilution=100, notify=True)
        url = "/api/cold"
        assert client.post(url,headers=b,json=data).status_code == 404
        for _ in range(2):
            assert client.post(url,headers=a,json=data).is_success
        second = dict(data,operation_id=str(uuid4()))
        assert client.post(url,headers=a,json=second).is_success
        assert client.post(url,headers=a,json=dict(second,operation_id=str(uuid4()))).status_code == 409
        assert len(client.get(url,headers=a).json()) == 2
        assert client.get(url,headers=b).json() == []
        assert client.delete(f"/api/coffees/{coffee}",headers=a).status_code == 409
        assert client.delete(f"/api/recipes/{recipe}",headers=a).status_code == 409
        assert client.get("/api/stock",headers=a).json()[0]["current_quantity"] == 10
        assert not client.get("/api/extractions",headers=a).json()
        sent=[]
        monkeypatch.setattr(cold_reminders,"deliver",lambda uid,kind:sent.append(kind))
        from backend.models import ColdBatch
        from backend.database import SessionLocal
        with SessionLocal() as db:
            row = db.query(ColdBatch).filter_by(key=data["operation_id"]).one()
            db.query(ColdBatch).filter_by(key=second["operation_id"]).update({"notified":True})
            original_due = row.due_at
            row.due_at = (now + timedelta(hours=2)).replace(tzinfo=None)
            row.plan = {**row.plan, "updates": [(now-timedelta(seconds=5)).isoformat()]}
            db.commit()
            cold_reminders.dispatch()
            cold_reminders.dispatch()
            assert sent == ["cold"]
            sent.clear()
            db.refresh(row)
            assert not row.notified and not row.plan["updates"]
            row.due_at = original_due
            db.query(ColdBatch).filter_by(key=second["operation_id"]).update({"notified":False})
            db.commit()
        assert actual_delay() == 0
        cold_reminders.dispatch()
        cold_reminders.dispatch()
        assert actual_delay() == 21600
        assert sent == ["cold"]
        assert len([r for r in client.get("/api/notifications",headers=a).json() if r["type"]=="cold"]) == 2
        finish = url+"/"+data["operation_id"]+"/finish"
        result = dict(finished_at=now.isoformat(),filtered=410,dilution=100,rating=5)
        assert client.put(finish,headers=b,json=result).status_code == 404
        for _ in range(2):
            assert client.put(finish,headers=a,json=result).json()["result"]["volume"] == 510
        assert client.put(finish,headers=a,json=dict(result,filtered=200)).status_code == 409
        assert client.delete(url+"/"+second["operation_id"],headers=a).is_success
        assert client.get(url,headers=a).json() == []
        item, = client.get("/api/extractions",headers=a).json()
        assert item["total_time"] == 46800 and item["cold_result"]["filtered"] == 410
        stats = client.get("/api/stats?method=Cold%20Brew", headers=a).json()
        assert stats["cold"]["volume"] == 510 and stats["cold"]["hours"] == 13
        assert stats["totalExtractions"] == 1 and stats["totalConsumption"] == data["dose"]
        assert client.get("/api/stats", headers=b).json()["totalExtractions"] == 0
        assert client.get("/api/stock",headers=a).json()[0]["current_quantity"] == 10


def test_overnight_duration_limits_and_original_method():
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "cold")
        url = "/api/extractions"
        assert client.post(url, headers=auth, json={"total_time":7201}).status_code == 422
        payload = dict(recipe_payload(None), method="Cold Brew", water_temp=4)
        rid = client.post("/api/recipes", headers=auth, json=payload).json()["id"]
        body = dict(recipe_id=rid, total_time=172800, operation_id=str(uuid4()))
        first = client.post(url, headers=auth, json=body)
        assert first.is_success and first.json()["total_time"] == 172800
        assert client.post(url, headers=auth, json=body).json()["id"] == first.json()["id"]
        body.update(total_time=172801, operation_id=str(uuid4()))
        assert client.post(url, headers=auth, json=body).status_code == 422
        assert client.put(f"/api/recipes/{rid}", headers=auth, json={"method":"V60"}).is_success
        body.update(total_time=43200)
        assert client.post(url, headers=auth, json=body).status_code == 422
        assert client.get(url, headers=auth).json()[0]["recipe"]["method"] == "Cold Brew"


def test_repeat_uses_original_dose_and_isolation():
    from uuid import uuid4

    # This scenario creates two accounts from the same test client.
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "repeat")
        other, _ = register_verify_login(client, "another")
        coffee = client.post("/api/coffees", headers=auth, json=coffee_payload()).json()["id"]
        stock = client.get("/api/stock", headers=auth).json()[0]["id"]
        client.put(f"/api/stock/{stock}", headers=auth, json={"current_quantity": 30})
        recipe = client.post("/api/recipes", headers=auth, json=recipe_payload(coffee)).json()["id"]
        url = "/api/extractions"
        body = dict(operation_id=str(uuid4()), recipe_id=recipe, coffee_id=coffee, total_time=125)
        body.update(actual_water=236.5)
        first = client.post(url, headers=auth, json=body).json()["id"]
        client.post("/api/sensory-logs", headers=auth, json={"coffee_id": coffee, "extraction_id": first, "aroma_score": 10})
        preview = f"{url}/{first}/repeat"
        assert client.get(preview, headers=other).status_code == 404
        response = client.put(f"/api/recipes/{recipe}", headers=auth, json={**recipe_payload(coffee), "coffee_weight": 20, "water_weight": 330, "method": "Chemex", "name":"Alterada"})
        assert response.is_success
        info = client.get(preview, headers=auth).json()
        assert info["recorded"] and info["available"] == info["dose"] == 15
        assert info["historical"] and info["water"] == 240 and info["previous_water"] == 236.5
        assert info["recipe"]["method"] == "V60"
        cards = client.get("/api/community/sources/brew", headers=auth).json()
        assert cards[0]["card"]["method"] == "V60"
        saved = client.get(url, headers=auth).json()[0]
        assert saved["actual_water"] == 236.5 and saved["planned_water"] == 240
        assert saved["recipe"]["name"] == "V60 claro"
        assert client.get("/api/history?method=V60", headers=auth).json()["items"][0]["id"] == first
        assert not client.get("/api/history?method=Chemex", headers=auth).json()["items"]
        assert client.get("/api/dashboard", headers=auth).json()["recent"][0]["recipe"] == "V60 claro"
        assert client.post(url, headers=auth, json={**body,"actual_water":-1}).status_code == 422
        assert client.post(url, headers=auth, json={**body,"actual_water":238}).status_code == 409
        body.pop("actual_water")
        assert info["previous_score"] == 6 and info["previous_seconds"] == 125
        body.update(operation_id=str(uuid4()), repeat_of=first, repeat_dose=15)
        assert client.post(url, headers=auth, json={**body, "repeat_dose": 1}).status_code == 409
        second = client.post(url, headers=auth, json=body).json()
        assert second["stock_deducted"] == 15 and second["id"] != first
        assert second["recipe"]["method"] == "V60" and second["actual_water"] is None
        assert client.post(url, headers=auth, json=body).json()["id"] == second["id"]
        assert client.get(preview, headers=auth).json()["available"] == 0
        body.update(operation_id=str(uuid4()))
        assert client.post(url, headers=auth, json=body).status_code == 409
        assert len(client.get(url, headers=auth).json()) == 2
        assert len(client.get("/api/history/comparisons", headers=auth).json()["items"]) == 1

        # A queued brew finished on Dec 31 in São Paulo, before the recipe changed.
        client.put(f"/api/stock/{stock}", headers=auth, json={"current_quantity": 40})
        queued = dict(operation_id=str(uuid4()), recipe_id=recipe, coffee_id=coffee,
                      total_time=100, brew_dose=10, recipe_at_start=recipe_payload(None),
                      finished_at="2025-01-01T01:05:00Z", actual_water=159.5)
        offline = client.post(url, headers=auth, json=queued).json()
        assert offline["planned_water"] == 160 and offline["recipe"]["method"] == "V60"
        assert client.post(url, headers=auth, json=queued).json()["id"] == offline["id"]
        assert client.get(preview, headers=auth).json()["available"] == 30
        day = client.get("/api/history?start=2024-12-31&end=2024-12-31", headers=auth)
        assert [item["id"] for item in day.json()["items"]] == [offline["id"]]


def test_history_filters_highlights_and_saved_pairs(monkeypatch):
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "history")
        other, _ = register_verify_login(client, "private")
        coffee = client.post("/api/coffees", headers=auth, json=coffee_payload()).json()["id"]
        stock = client.get("/api/stock", headers=auth).json()[0]["id"]
        client.put(f"/api/stock/{stock}", headers=auth, json={"current_quantity": 90})
        recipe = client.post("/api/recipes", headers=auth, json=recipe_payload(coffee)).json()["id"]
        root = "/api/history"
        def get(path=""):
            return client.get(root + path, headers=auth).json()
        assert get("/highlights")["best"] is None
        ids = [client.post("/api/extractions", headers=auth, json=dict(recipe_id=recipe, total_time=t)).json()["id"] for t in (110, 190, 210)]
        for idx, score in [(0, 3), (0, 9), (1, 5)]:
            body = {k + "_score": score for k in ("aroma", "acidity", "body", "sweetness", "aftertaste")}
            body.update(coffee_id=coffee, extraction_id=ids[idx], perceived_notes="cacau")
            assert client.post("/api/sensory-logs", headers=auth, json=body).is_success
        highlights = get("/highlights")
        assert highlights["best"]["id"] == ids[0]
        assert highlights["recipe"]["score"] == 7 and highlights["recipe"]["count"] == 2
        assert [i["id"] for i in get("?order=best")["items"]] == ids
        with monkeypatch.context() as m:
            m.setattr("backend.routers.history.PAGE", 1)
            params = {"order": "best"}
            for ident in ids:
                part = client.get(root, headers=auth, params=params).json()
                assert [item["id"] for item in part["items"]] == [ident]
                params["cursor"] = part["next_cursor"]
            assert params["cursor"] is None
        assert len(get("?method=V60&q=cacau&minimum=8")["items"]) == 1
        assert len(get("?q=bourbon&start=2000-01-01")["items"]) == 3
        assert get("?end=2000-01-01")["items"] == []
        assert get("?q=%25")["items"] == []
        assert client.get(root+"?start=2025-01-01&end=2024-01-01",headers=auth).status_code == 422
        fav = root + f"/favorites/{ids[0]}"
        pair = root + f"/comparisons/{ids[0]}/{ids[1]}"
        for path in (fav, pair):
            assert client.put(path+"?enabled=true", headers=other).status_code == 404
            for _ in range(2):
                assert client.put(path+"?enabled=true", headers=auth).is_success
        assert len(get("?favorites=true")["items"]) == 1
        pairs = get("/comparisons")["items"]
        assert len(pairs) == 1 and pairs[0][0]["attributes"] == [9] * 5
        assert pairs[0][1]["attributes"] == [5] * 5
        assert client.get(root+"/comparisons", headers=other).json()["items"] == []
        for path in (fav, pair):
            assert client.put(path+"?enabled=false", headers=auth).is_success
        assert not get("/comparisons")["items"] and not get("?favorites=true")["items"]


def test_stock_forecast():
    from datetime import timedelta

    from backend.config import utc_now
    from backend.forecast import project
    from backend.models import StockMovement

    now = utc_now()
    assert project(now, 100, 50, now, 1, 20).daily_g is None
    assert project(now, 100, 50, now - timedelta(days=40), 3, 90).daily_g == 3
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "forecast")
        other, _ = register_verify_login(client, "isolated")
        client.post("/api/coffees", headers=auth, json=coffee_payload())
        url = "/api/stock"
        item = client.get(url, headers=auth).json()[0]
        assert item["forecast"]["daily_g"] is None
        stock = item["id"]

        def adjust(qty, minimum=50):
            response = client.put(
                f"{url}/{stock}", headers=auth,
                json={"current_quantity": qty, "min_quantity": minimum},
            )
            assert response.status_code == 200

        def alerts(headers):
            items = client.get("/api/notifications", headers=headers).json()
            return [x for x in items if x["type"].startswith("stock_")]

        adjust(150)
        with engine.begin() as conn:
            conn.execute(StockMovement.__table__.insert(), [
                dict(stock_id=stock, action_type="consumo", quantity_changed=-15,
                     created_at=now - timedelta(days=i)) for i in range(3)
            ])
        forecast = client.get(url, headers=auth).json()[0]["forecast"]
        assert forecast["days_left"] == 10
        assert forecast["days_to_minimum"] == 7
        assert forecast["next_week_g"] == 105
        assert not alerts(other)
        warning, = alerts(auth)
        assert warning["type"] == "stock_forecast"
        adjust(120)
        assert alerts(auth)[0]["id"] == warning["id"]
        adjust(50)
        assert [a["type"] for a in alerts(auth)] == ["stock_low"]
        adjust(10)
        assert [a["type"] for a in alerts(auth)] == ["stock_critical"]
        adjust(10, 0)
        assert not alerts(auth)
        adjust(120)
        assert alerts(auth)[0]["id"] != warning["id"]
        client.post(f"{url}/{stock}/refill?quantity_added=250&operation_id={uuid4()}", headers=auth)
        assert not alerts(auth)


def test_sensory_recommendations(monkeypatch):
    import httpx

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    sent = []

    async def fake_post(self, url, json, headers):
        sent.append(json["messages"][-1]["content"])
        return httpx.Response(200, json={"choices": [{"message": {"content": "Teste"}}]})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    monkeypatch.setattr(get_settings(), "openrouter_api_key", "test")
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "palate")
        other, _ = register_verify_login(client, "unrelated")

        def profile(headers):
            return client.get("/api/sensory-explorer/profile", headers=headers).json()

        data = dict(coffee_payload(), sensory_notes="Mel, cacau", roast_level="Clara")
        coffee = client.post("/api/coffees", headers=auth, json=data).json()["id"]
        stock = client.get("/api/stock", headers=auth).json()[0]["id"]
        client.post(f"/api/stock/{stock}/refill?quantity_added=250&operation_id={uuid4()}", headers=auth)
        for i in range(2):
            body = dict(coffee_id=coffee, perceived_notes="mel; MEL, Cacau",
                        comments="privado", unperceived_notes="abacaxi", aroma_score=7+i)
            assert client.post("/api/sensory-logs", headers=auth, json=body).is_success
            if i == 0:
                assert not profile(auth)["recommended_coffee"]
            brew = dict(coffee_id=coffee, total_time=120, rating=4+i)
            assert client.post("/api/extractions", headers=auth, json=brew).is_success
            if i == 0:
                assert not profile(auth)["preferred_roast"]
        result = profile(auth)
        assert result["avg_aroma"] == 7.5
        for period in ("week", "month", "year"):
            path = "/api/studio/reports/" + period
            report = client.get(path, headers=auth).json()
            assert report["score"] == 4.5 and report["best"][0]["rating"] == 5
            assert report["series"][-1]["scores"][0] == 7.5
            assert client.get(path, headers=other).json()["best"] == []
        detail = "/api/extractions?extraction_id=" + str(report["best"][0]["id"])
        assert client.get(detail, headers=other).json() == []
        assert [x["rating"] for x in client.get(detail, headers=auth).json()] == [5]
        assert result["note_counts"] == {"Mel": 2, "Cacau": 2}
        assert result["preferred_roast"] == "Clara"
        assert result["recommended_coffee"] == data["name"]
        assert not profile(other)["total_evaluations"]
        for enabled in (False, True):
            response = client.post("/api/ai/chat", headers=auth,
                                   json={"message": "Sugestão?", "use_profile": enabled})
            assert response.is_success
        assert sent[0] == "Sugestão?"
        assert client.post("/api/ai/chat", headers=auth, json={
            "message": "Teste", "use_routine": True,
            "routine": {"gear": ["Moedor"], "extra": ["ignorar"]},
        }).is_success
        assert 'Moedor' in sent[2] and 'ignorar' not in sent[2]
        assert data["name"] in sent[2] and "privado" not in sent[2]
        assert "Clara" in sent[1] and "Cacau" in sent[1]
        assert "privado" not in sent[1] and "abacaxi" not in sent[1]
        client.put(f"/api/stock/{stock}", headers=auth,
                   json={"current_quantity": 0, "min_quantity": 0})
        assert profile(auth)["recommended_coffee"] is None


def test_diary_brew_rating_history_and_profile():
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        auth, _ = register_verify_login(client, "taster")
        other, _ = register_verify_login(client, "separate")
        data = dict(coffee_payload(), roast_level="Clara")
        coffee = client.post("/api/coffees", headers=auth, json=data).json()["id"]
        brew = dict(coffee_id=coffee, total_time=130)
        ids = [client.post("/api/extractions", headers=auth, json=brew).json()["id"]
               for _ in range(2)]
        url = "/api/sensory-logs"
        profile = "/api/sensory-explorer/profile"
        payload = dict(extraction_id=ids[0], brew_rating=5)
        assert client.post(url, headers=other, json=payload).status_code == 400
        assert client.post(url, headers=auth, json={"brew_rating": 5}).status_code == 400
        invalid = dict(payload, brew_rating=6)
        assert client.post(url, headers=auth, json=invalid).status_code == 422
        assert client.post(url, headers=auth, json=payload).json()["coffee_id"] == coffee
        assert client.post(url, headers=auth, json={"extraction_id": ids[0]}).is_success
        assert client.get(profile, headers=auth).json()["preferred_roast"] is None
        assert client.post(url, headers=auth, json=dict(payload, extraction_id=ids[1])).is_success
        result = client.get(profile, headers=auth).json()
        assert result["preferred_roast"] == "Clara" and result["roast_samples"] == 2
        rows = client.get("/api/history", headers=auth).json()["items"]
        assert all(r["rating"] == 5 and r["score"] == 5 for r in rows)
        assert client.post(url, headers=auth, json=dict(payload, brew_rating=1)).is_success
        assert client.get(profile, headers=auth).json()["preferred_roast"] is None


def test_studio_privacy_import_and_custom_dose():
    from uuid import uuid4

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        a, _ = register_verify_login(client, "studio")
        b, _ = register_verify_login(client, "reader")
        url = "/api/studio/me"
        body = {"handle": "barista_5", "methods": "V60"}
        public = "/api/studio/public/barista_5"
        assert client.put(url, headers=a, json=body).is_success
        assert client.get(public).status_code == 404
        assert client.put(url, headers=b, json=body).status_code == 409
        assert client.put(url, headers=a, json=dict(body, visible=True)).is_success
        assert set(client.get(public).json()) == {"handle", "bio", "methods", "visible", "cover"}
        assert client.put(url, headers=a, json=body).is_success
        assert client.get(public).status_code == 404

        coffee = client.post("/api/coffees", headers=a, json=coffee_payload()).json()["id"]
        stock = client.get("/api/stock", headers=a).json()[0]["id"]
        client.put(f"/api/stock/{stock}", headers=a, json={"current_quantity": 30})
        recipe = client.post("/api/recipes", headers=a, json=recipe_payload(None)).json()
        rid = recipe["id"]
        link = f"/api/studio/links/{rid}"
        assert client.post(link, headers=b).status_code == 404
        code = client.post(link, headers=a).json()["code"]
        copy = "/api/studio/copy/" + code
        shared = client.get(copy).json()
        assert "user_id" not in shared and "coffee_id" not in shared
        assert client.post("/api/recipes", headers=b, json=shared).is_success
        assert client.delete(link, headers=b).status_code == 404
        assert client.delete(link, headers=a).is_success
        assert client.get(copy).status_code == 404

        brew = dict(recipe_id=rid, coffee_id=coffee, total_time=120, brew_dose=20,
                    operation_id=str(uuid4()))
        for _ in range(2):
            result = client.post("/api/extractions", headers=a, json=brew).json()
            assert result["stock_deducted"] == 20
        preview = client.get("/api/extractions/{}/repeat".format(result["id"]), headers=a).json()
        assert preview["dose"] == 20
        assert preview["water"] == round(recipe["water_weight"] * 20 / recipe["coffee_weight"], 1)
        assert client.post("/api/extractions", headers=a, json=dict(brew, brew_dose=21)).status_code == 409
        assert client.post("/api/extractions", headers=a, json=dict(brew, operation_id=str(uuid4()))).status_code == 409
        assert client.get("/api/stock", headers=a).json()[0]["current_quantity"] == 10
        assert client.get("/api/extractions", headers=a).json()[0]["coffee_weight"] == 20
        progress = client.get(url, headers=a).json()
        assert progress["xp"] == 10 and progress["week"]["days"] == progress["streak"] == 1
        assert client.get(url, headers=b).json()["xp"] == 0


def test_community_visibility_and_moderation(monkeypatch):
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        a, owner = register_verify_login(client, "publisher")
        b, _ = register_verify_login(client, "reader")
        c, mod = register_verify_login(client, "reviewer")
        url = "/api/community"
        posts = url + "/posts"
        profile = "/api/studio/me"

        def feed(headers, mode="all"):
            r = client.get(posts, headers=headers, params={"mode": mode})
            assert r.is_success and "no-store" in r.headers["cache-control"]
            return r.json()["items"]

        assert client.get(posts).status_code == 401
        assert client.post(posts, headers=b, json={"body":"hello"}).status_code == 403
        for h,name in [(a,"coffee_a"),(b,"coffee_b")]:
            assert client.put(profile,headers=h,json={"handle":name,"visible":True}).is_success
        brew = client.post("/api/extractions",headers=a,json={"total_time":110,"notes":"private"}).json()
        payload = {"kind":"brew","source":brew["id"],"body":"V60"}
        assert client.post(posts, headers=b,json=payload).status_code == 422
        assert client.post(posts, headers=a,json={"body":"  "}).status_code == 422
        pid = client.post(posts, headers=a,json=payload).json()["id"]
        post = posts + f"/{pid}"
        entry = url + f"/entries/{pid}"
        item, = feed(b)
        assert item["card"]["time"] == 110 and owner["email"] not in str(item)
        assert "private" not in str(item)
        assert not feed(b,"following")
        people = url + "/people/coffee_a/"
        assert client.put(people+"follow",headers=b).is_success
        assert client.put(people+"follow",headers=b).is_success
        assert feed(b,"following")[0]["following"]

        def alerts():
            response = client.get("/api/notifications", headers=a)
            assert "no-store" in response.headers["cache-control"]
            return [r["type"] for r in response.json() if r["type"] in ("like","follow","comment")]

        assert alerts() == ["follow"]
        for key in ("like","save"):
            for _ in range(2):
                assert client.put(post+f"/marks/{key}?enabled=true",headers=b).is_success
        assert feed(b,"saved")[0]["likes"] == 1 and not feed(a,"saved")
        thread = post+"/comments"
        assert client.post(thread,headers=b,json={"body":"Que lindo"}).is_success
        cid = client.get(thread,headers=a).json()[0]["id"]
        assert feed(a)[0]["comments"] == 1
        assert sorted(alerts()) == ["comment", "follow", "like"]
        assert client.delete(entry,headers=b).status_code == 404
        assert client.delete(url+f"/entries/{cid}",headers=c).status_code == 404
        assert feed(b,"comments")[0]["id"] == cid and not feed(c,"comments")
        assert client.put(profile, headers=b, json={"handle":"coffee_b","visible":False}).is_success
        assert not alerts() and not client.get(thread, headers=a).json()
        assert feed(b,"comments")[0]["body"] == "Que lindo"
        assert client.put(profile, headers=b, json={"handle":"coffee_b","visible":True}).is_success
        assert client.put(people+"block",headers=b).is_success
        assert not feed(b,"saved") and not feed(b)
        assert not alerts() and feed(a)[0]["likes"] == 0
        assert client.get("/api/studio/public/coffee_a",headers=b).status_code == 404
        assert client.get("/api/studio/public/coffee_b",headers=a).status_code == 404
        assert client.get("/api/studio/public/coffee_a").is_success
        assert client.put(post+"/marks/like?enabled=true",headers=b).status_code == 404
        assert not feed(a)[0]["comments"]
        assert client.get(thread,headers=b).status_code == 404
        assert client.put(url+"/people/coffee_b/follow",headers=a).status_code == 404
        assert client.get(url+"/blocked",headers=b).json() == ["coffee_a"]
        assert client.put(people+"unblock",headers=b).is_success
        assert not feed(b,"following")
        assert client.delete(url+f"/entries/{cid}",headers=a).is_success
        assert not feed(b,"comments")
        assert client.delete(url+f"/entries/{cid}",headers=b).status_code == 404
        assert not feed(a)[0]["comments"]
        client.put(profile,headers=a,json={"handle":"coffee_a","visible":False})
        assert not feed(b)
        assert feed(a,"mine")[0]["id"] == pid
        assert client.post(thread,headers=b,json={"body":"hello"}).status_code == 404
        client.put(profile,headers=a,json={"handle":"coffee_a","visible":True})
        assert client.post(entry+"/report",headers=a,json={"reason":"Spam"}).status_code == 422
        assert client.post(entry+"/report",headers=b,json={"reason":"Spam"}).is_success
        assert client.post(entry+"/report",headers=b,json={"reason":"Spam"}).status_code == 404
        assert not feed(b) and feed(c)
        queue = url + "/reports"
        monkeypatch.setenv("COMMUNITY_MODERATORS",mod["email"])
        def moderation_alerts(headers):
            items = client.get("/api/notifications", headers=headers).json()
            return [item for item in items if item["type"] == "moderation"]

        assert not moderation_alerts(a)
        assert moderation_alerts(c)[0]["action_url"] == "#/community"
        assert client.get(queue,headers=a).status_code == 403
        assert client.get(queue,headers=c).json()[0]["reason"] == "Spam"
        assert client.put(queue+f"/{pid}?hide=true",headers=b).status_code == 403
        assert client.put(queue+f"/{pid}?hide=true",headers=c).is_success
        assert not feed(c) and not client.get(queue,headers=c).json()
        assert not moderation_alerts(c)
        taste = client.post("/api/sensory-logs",headers=a,json={"comments":"secret"}).json()
        choice = client.get(url+"/sources/taste",headers=a).json()[0]
        assert "secret" not in str(choice)
        assert client.post(posts,headers=a,json={"kind":"taste","source":taste["id"],"body":"Prova"}).is_success
        assert len(feed(b)[0]["card"]["scores"]) == 5

        # Deleting the thread clears comments, their reports, saves and alerts.
        root = feed(b)[0]["id"]
        replies = posts + f"/{root}/comments"
        assert client.post(replies,headers=b,json={"body":"Gostei!"}).is_success
        reply = client.get(replies,headers=a).json()[0]["id"]
        assert "comment" in alerts()
        assert client.post(url+f"/entries/{reply}/report",headers=c,json={"reason":"Spam"}).is_success
        assert moderation_alerts(c)
        assert client.put(posts+f"/{root}/marks/save?enabled=true",headers=b).is_success
        assert client.delete(url+f"/entries/{root}",headers=a).is_success
        assert not alerts() and not moderation_alerts(c)
        assert not feed(b,"comments") and not feed(b,"saved")
        assert client.get(replies,headers=b).status_code == 404
        assert client.get(url+"/sources/taste",headers=a).json()[0]["id"] == taste["id"]


def test_discovery_inbox(monkeypatch):
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        a,_=register_verify_login(client,"beans")
        b,_=register_verify_login(client,"fan")
        for h,name in [(a,"lab_beans"),(b,"lab_fan")]:
            assert client.put("/api/studio/me",headers=h,json={"handle":name,"visible":True}).is_success
        base="/api/community"
        def search():
            return client.get(base+"/discover?q=arara",headers=b).json()["coffees"]
        def inbox():
            return {n["type"] for n in client.get("/api/notifications",headers=a).json()}
        cid=client.post("/api/coffees",headers=a,json={"name":"Arará","origin":"BR","roastery":"Estrela"}).json()["id"]
        data=dict(kind="coffee",source=cid,body="Provei",rating=5)
        assert not search()
        assert client.post(base+"/posts",headers=b,json=data).status_code==422
        for stars in [5,4]:
            data["rating"]=stars
            pid=client.post(base+"/posts",headers=a,json=data).json()["id"]
        coffee,=search()
        assert coffee["average"]==4 and coffee["votes"]==1
        assert client.put(base+"/push",headers=a,json={"endpoint":"https://example.org/"}).status_code==422
        assert client.get(base+"/push",headers=a).json()["key"]
        from backend import webpush
        sent=[]
        def push(url,**kwargs):
            sent.append(kwargs)
            return webpush.httpx.Response(410)
        monkeypatch.setattr(webpush.httpx,"post",push)
        assert client.put(base+"/push",headers=a,json={"endpoint":"https://fcm.googleapis.com/fcm/send/demo"}).is_success
        rid=client.post("/api/recipes",headers=a,json=recipe_payload(cid)).json()["id"]
        assert client.post(base+"/posts",headers=a,json=dict(kind="recipe",source=rid,body="V60")).is_success
        recipe=client.get(base+"/discover?q=V60",headers=b).json()["recipes"][0]
        assert recipe["card"]["water"]==240 and "coffee_id" not in recipe["card"]
        route=base+"/people/lab_beans/"
        assert client.put(route+"follow",headers=b).is_success
        assert len(sent)==1 and sent[0]["content"]==b"" and not sent[0]["follow_redirects"]
        assert sent[0]["headers"]["Authorization"].startswith("vapid t=")
        assert not client.get(base+"/push",headers=a).json()["devices"]
        mark=base+f"/posts/{pid}/marks/like?enabled="
        assert client.put(mark+"true",headers=b).is_success
        assert {"like","follow","challenge"}<=inbox()
        assert client.put(mark+"false",headers=b).is_success
        assert "like" not in inbox()
        assert client.put(route+"block",headers=b).is_success
        assert not search() and "follow" not in inbox()


def test_coffee_label_private_preview(monkeypatch):
    from io import BytesIO
    import httpx
    from PIL import Image

    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    image=BytesIO()
    Image.new("RGB",(80,80),"white").save(image,"PNG")
    files={"file":("label.png",image.getvalue(),"image/png")}
    url="/api/ai/coffee-label"
    calls=[]
    async def provider(self,url,json,headers):
        calls.append(url)
        assert json["messages"][1]["content"][0]["image_url"]["url"].startswith("data:image/webp;base64,")
        assert json["response_format"]["type"]=="json_schema"
        if len(calls)>1:
            return httpx.Response(200,json={"choices":[]})
        return httpx.Response(200,json={"choices":[{"message":{"content":'{"origin":"Brasil","name":null,"process":"Lavado","invalid":"omit"}'}}],"usage":{"total_tokens":43}})
    monkeypatch.setattr(httpx.AsyncClient,"post",provider)
    with TestClient(app) as client:
        headers,_=register_verify_login(client,"label")
        assert client.post(url,files=files).status_code==401
        cfg=get_settings()
        monkeypatch.setattr(cfg,"openrouter_api_key",None)
        assert client.post(url,files=files,headers=headers).status_code==503
        monkeypatch.setattr(cfg,"openrouter_api_key","mock")
        monkeypatch.setattr(cfg,"ai_daily_limit",2)
        assert client.post(url,files={"file":("bad.png",b"bad","image/png")},headers=headers).status_code==400
        result=client.post(url,files=files,headers=headers)
        assert result.json()=={"origin":"Brasil","process":"Lavado"}
        assert result.headers["cache-control"]=="no-store"
        assert client.post(url,files=files,headers=headers).status_code==502
        assert client.post(url,files=files,headers=headers).status_code==429
        assert len(calls)==2
        assert client.get("/api/ai/sessions",headers=headers).json()==[]
        assert client.get("/api/dashboard",headers=headers).json()["coffees"]==0


def test_privacy_sessions_and_erasure():
    with engine.begin() as conn:
        conn.execute(AuthWindow.__table__.delete())
    with TestClient(app) as client:
        first, me = register_verify_login(client, "privacy")
        other, them = register_verify_login(client, "unrelated")
        login = dict(email=me["email"], password="StrongPass42")
        web = client.post("/api/auth/login", json=login, headers={"X-Coffee-Session":"browser"})
        assert "httponly" in web.headers["set-cookie"].lower()
        marker = web.json()["access_token"]
        assert marker.startswith("browser.")
        here = {"Authorization": "Bearer " + marker}
        with TestClient(app) as isolated:
            assert isolated.get("/api/auth/me", headers=here).status_code == 401
        sessions = "/api/auth/sessions"
        rows = client.get(sessions, headers=here).json()
        assert len(rows) == 2 and sum(r["current"] for r in rows) == 1
        path = sessions + "/" + next(r["id"] for r in rows if not r["current"])
        push = "/api/community/push"
        assert client.put(push, headers=first, json={"endpoint":"https://fcm.googleapis.com/fcm/send/session"}).is_success
        assert client.get(push, headers=here).json()["devices"]
        assert client.delete(path, headers=other).status_code == 404
        assert client.delete(path, headers=here).is_success
        assert not client.get(push, headers=here).json()["devices"]
        assert client.get("/api/auth/me", headers=first).status_code == 401
        assert client.post("/api/coffees", headers=here, json=coffee_payload("Personal")).is_success
        assert client.post("/api/coffees", headers=other, json=coffee_payload("Unrelated")).is_success
        archive = client.get("/api/auth/export", headers=here)
        assert "no-store" in archive.headers["cache-control"]
        assert [c["name"] for c in archive.json()["cafes"]] == ["Personal"]
        assert all(field not in archive.text for field in ("hashed_password","google_sub","token_hash",them["email"],marker))
        def erase(password):
            return client.request("DELETE", "/api/auth/account", headers=here,
                                  json=dict(confirm="EXCLUIR", password=password))
        assert erase("wrong").status_code == 403
        assert erase("StrongPass42").is_success
        assert client.get("/api/auth/me", headers=here).status_code == 401
        assert client.post("/api/auth/login", json=login).status_code == 401
        assert [c["name"] for c in client.get("/api/coffees", headers=other).json()] == ["Unrelated"]
        assert client.post("/api/auth/sign-out", headers=other).is_success
        assert client.get("/api/auth/me", headers=other).status_code == 401


def test_operational_metrics_are_private(monkeypatch):
    secret = uuid4().hex
    monkeypatch.setenv("OPS_METRICS_TOKEN", secret)
    with TestClient(app) as client:
        assert client.get("/health/live").is_success
        assert client.get("/health/ready").is_success
        assert client.get("/api/ops/metrics").status_code == 404
        headers = {"X-Ops-Token":secret}
        report = client.get("/api/ops/metrics", headers=headers)
        assert report.json()["samples"] > 0 and "pool" in report.json()
        assert secret not in report.text
        assert "no-store" in report.headers["cache-control"]


def test_cold_scheduler_sleeps_and_wakes_on_new_batch(monkeypatch):
    import asyncio
    from backend import cold_reminders
    async def run():
        stop, changed, delivered = asyncio.Event(), asyncio.Event(), asyncio.Event()
        loop = asyncio.get_running_loop()
        waiting = asyncio.Event()
        calls = []
        def delay():
            calls.append(True)
            if len(calls) == 1:
                loop.call_soon_threadsafe(waiting.set)
            return 0 if len(calls) == 2 else 21600
        monkeypatch.setattr(cold_reminders, "next_delay", delay)
        monkeypatch.setattr(cold_reminders, "dispatch", lambda: loop.call_soon_threadsafe(delivered.set))
        task = asyncio.create_task(cold_reminders.watch(stop, changed))
        await asyncio.wait_for(waiting.wait(), 3)
        changed.set()
        await asyncio.wait_for(delivered.wait(), 3)
        stop.set()
        changed.set()
        await asyncio.wait_for(task, 3)
        assert 2 <= len(calls) <= 3
    asyncio.run(run())


def test_northflank_origin(monkeypatch):
    import pytest
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("NF_HOSTS", "web--coffee-lab.code.run")
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
    try:
        get_settings.cache_clear()
        assert get_settings().public_base_url == get_settings().allowed_origins == "https://web--coffee-lab.code.run"
        monkeypatch.setenv("NF_HOSTS", "web.code.run.evil.invalid")
        get_settings.cache_clear()
        with pytest.raises(RuntimeError):
            get_settings()
        monkeypatch.setenv("PUBLIC_BASE_URL", "https://coffee.example.com")
        get_settings.cache_clear()
        assert get_settings().allowed_origins == "https://coffee.example.com"
    finally:
        get_settings.cache_clear()


def test_deployed_revision_header(monkeypatch):
    from backend.operations import live
    monkeypatch.setenv("NF_DEPLOYMENT_SHA", "a"*40)
    assert live().headers["X-Coffee-Revision"] == "a"*40
    monkeypatch.setenv("NF_DEPLOYMENT_SHA", "invalid")
    assert "X-Coffee-Revision" not in live().headers


def test_cold_intervals():
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    from backend.services.cold import schedule
    from backend.cold_schemas import StartCold
    start = datetime(2026, 12, 16, 0)  # 21h São Paulo
    zone = ZoneInfo("America/Sao_Paulo")
    due = start + timedelta(hours=12)
    for hours in [1, 2, 4]:
        assert len(schedule(start, due, start, hours, zone, False)) == 12 // hours - 1
    assert schedule(start, due, start, 2, zone, True) == ["2026-12-16T10:00:00+00:00"]
    assert not schedule(start, due, due, 1, zone, False)
    assert StartCold.model_fields["interval_hours"].default == 0
