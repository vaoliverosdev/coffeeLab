"""Shared HTTP contract. Keep legacy paths and successful payloads stable."""
from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from backend.services.errors import ServiceError

VERSION = "v1"
PREFIX = f"/api/{VERSION}"
CODES = {
    400: "bad_request", 401: "unauthorized", 403: "forbidden", 404: "not_found",
    405: "method_not_allowed", 409: "conflict", 413: "too_large",
    422: "validation_error", 429: "rate_limited", 500: "internal_error", 503: "unavailable",
}


def failure(status, detail, headers=None):
    return JSONResponse(
        status_code=status,
        headers=headers,
        content={"code": CODES.get(status, "request_failed"), "detail": jsonable_encoder(detail)},
    )


def install_api(app: FastAPI):
    @app.exception_handler(Exception)
    async def unexpected_error(request, exc):
        # ServerErrorMiddleware re-raises for logging after sending this response.
        return failure(500, "Erro interno. Tente novamente.", {
            "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
            "API-Version": VERSION, "X-Request-ID": getattr(request.state, "request_id", ""),
        })

    @app.exception_handler(ServiceError)
    @app.exception_handler(HTTPException)
    async def expected_error(request, exc):
        return failure(exc.status_code, exc.detail, getattr(exc, "headers", None))

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        # Never echo raw input (passwords, photos or tokens) in validation errors.
        issues = [
            {key: error[key] for key in ("loc", "msg", "type") if key in error}
            for error in exc.errors()
        ]
        return failure(422, issues)

    @app.get("/api/openapi.json", include_in_schema=False)
    async def versioned_schema():
        schema = app.openapi()
        paths = {
            PREFIX + path[4:]: entry for path, entry in schema["paths"].items()
            if path.startswith("/api/")
        }
        return {**schema, "paths": paths}

    @app.middleware("http")
    async def version(request: Request, call_next):
        path = request.scope["path"]
        if not path.startswith("/api/"):
            return await call_next(request)
        if path.startswith(PREFIX + "/"):
            # Normalize before route matching so both paths use identical dependencies.
            request.scope["path"] = "/api" + path[len(PREFIX):]
        response = await call_next(request)
        response.headers["API-Version"] = VERSION
        return response
