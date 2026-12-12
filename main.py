from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.bootstrap import ensure_auth_columns, get_allowed_origins
from backend.config import validate_runtime_settings
from backend.database import Base, engine
from backend.routers import (
    auth,
    barista,
    beverages,
    coffees,
    extractions,
    images,
    notifications,
    recipes,
    sensory,
    stock,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_runtime_settings()
    Base.metadata.create_all(bind=engine)
    ensure_auth_columns()
    yield


app = FastAPI(title="Coffee Lab", version="0.5.0", lifespan=lifespan)


app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=get_allowed_origins() != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
    if request.url.scheme == "https":
        response.headers.setdefault(
            "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
        )
    return response


for api in (
    auth,
    images,
    coffees,
    stock,
    recipes,
    beverages,
    barista,
    extractions,
    notifications,
    sensory,
):
    app.include_router(api.router)


BASE_DIR = Path(__file__).resolve().parent


static_path = BASE_DIR / "static"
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
    index_file = static_path / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return JSONResponse({"detail": "index.html não encontrado"}, status_code=404)
