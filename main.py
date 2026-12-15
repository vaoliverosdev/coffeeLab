import asyncio
import secrets
from backend import operations
from backend.cold_reminders import watch
from contextlib import asynccontextmanager
from pathlib import Path
from time import perf_counter

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api import failure, install_api
from backend.bootstrap import (
    migrate,
    get_allowed_origins,
)
from backend.config import validate_runtime_settings
from backend.routers import (
    auth,
    barista,
    beverages,
    coffees,
    cold,
    community,
    dashboard,
    extractions,
    history,
    images,
    label_scan,
    notifications,
    privacy,
    recipes,
    sensory,
    stock,
    studio,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_runtime_settings()
    await asyncio.to_thread(migrate)
    stop = asyncio.Event()
    cold_changed = asyncio.Event()
    worker = asyncio.create_task(watch(stop, cold_changed))
    monitor = asyncio.create_task(operations.log_summary(stop))
    try:
        yield {"cold_changed": cold_changed}
    finally:
        stop.set()
        cold_changed.set()
        await asyncio.gather(worker, monitor)


app = FastAPI(title="Coffee Lab", version="1.0.0", lifespan=lifespan)
install_api(app)
app.include_router(operations.router)


app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=get_allowed_origins() != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    start = perf_counter()
    status = 500
    error = None
    request.state.request_id = secrets.token_hex(12)
    try:
        response = await call_next(request)
        status = response.status_code
    except Exception as exc:
        error = exc
        raise
    finally:
        elapsed = (perf_counter() - start) * 1000
        if request.url.path.startswith(("/api/", "/health/")):
            operations.record(request, status, elapsed, error)
    response.headers["X-Request-ID"] = request.state.request_id
    if request.url.path.startswith(("/api/", "/health/")):
        if request.url.path.startswith(("/api/auth/", "/api/v1/auth/")):
            response.headers["Cache-Control"] = "private, no-store"
        response.headers.append("Server-Timing", f"app;dur={elapsed:.1f}")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Content-Security-Policy", "object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
    if request.url.scheme == "https":
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


for api in (
    dashboard,
    auth,
    images,
    coffees,
    cold,
    community,
    stock,
    recipes,
    beverages,
    barista,
    label_scan,
    extractions,
    history,
    notifications,
    privacy,
    sensory,
    studio,
):
    app.include_router(api.router)


BASE_DIR = Path(__file__).resolve().parent


static_path = BASE_DIR / "static"
# Keep the original manifest URL for existing installations.
@app.get("/static/manifest.json", include_in_schema=False)
async def app_manifest():
    return FileResponse(
        static_path / "manifest.json",
        media_type="application/manifest+json",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/favicon.ico", include_in_schema=False)
async def favicon():
    return FileResponse(
        static_path / "icons" / "coffee-bean-32.png",
        media_type="image/png",
        headers={"Cache-Control": "no-cache"},
    )


app.mount("/static", StaticFiles(directory=str(static_path)), name="static")


@app.get("/sw.js", include_in_schema=False)
async def service_worker():
    return FileResponse(
        BASE_DIR / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache"},
    )


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        return failure(404, "Rota da API indisponível.")
    index_file = static_path / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse({"detail": "index.html não encontrado"}, status_code=404)
