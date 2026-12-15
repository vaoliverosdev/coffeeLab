"""Process-local telemetry. Exclude URLs, parameters, headers and exception messages."""
import asyncio
from collections import Counter, deque
from datetime import datetime, timezone
import json
import logging
from math import ceil
import os
import re
import secrets
from threading import Lock
from time import monotonic, process_time

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from backend.database import engine

router = APIRouter()
started = monotonic()
lock = Lock()
counts = Counter()
latencies = deque(maxlen=1024)
incidents = deque(maxlen=30)
logger = logging.getLogger("coffee.operations")
logger.propagate = False
logger.setLevel(logging.INFO)
if not logger.handlers:
    logger.addHandler(logging.StreamHandler())


def record(request, status, elapsed, error=None):
    route = getattr(request.scope.get("route"), "path", "unmatched")
    entry = dict(time=datetime.now(timezone.utc).isoformat(), method=request.method[:12],
                 route=route, status=status, duration_ms=round(elapsed, 2),
                 request_id=request.state.request_id)
    if error:
        entry["exception"] = type(error).__name__
    with lock:
        counts[str(status // 100) + "xx"] += 1
        latencies.append(entry["duration_ms"])
        if status >= 500:
            incidents.append(entry)
    logger.info(json.dumps(entry, separators=(",", ":")))


@router.get("/health/live", include_in_schema=False)
def live():
    headers = {"Cache-Control": "no-store"}
    revision = os.getenv("NF_DEPLOYMENT_SHA", "")
    if re.fullmatch(r"[0-9a-f]{40}", revision):
        headers["X-Coffee-Revision"] = revision
    return JSONResponse({"status":"ok"}, headers=headers)


@router.get("/health/ready", include_in_schema=False)
def ready():
    begin = monotonic()
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1 FROM alembic_version")).scalar_one()
    except Exception:
        return JSONResponse({"status":"unavailable"}, status_code=503, headers={"Cache-Control":"no-store"})
    response = live()
    response.headers["Server-Timing"] = f"db;dur={(monotonic()-begin)*1000:.1f}"
    return response


@router.get("/api/ops/metrics", include_in_schema=False)
def metrics(request: Request):
    secret = os.environ.get("OPS_METRICS_TOKEN", "")
    supplied = request.headers.get("X-Ops-Token", "")
    if len(secret) < 32 or not secrets.compare_digest(secret.encode(), supplied.encode()):
        raise HTTPException(404, "Indisponível.")
    return JSONResponse(snapshot(), headers={"Cache-Control":"private, no-store"})


def snapshot():
    with lock:
        samples = sorted(latencies)
        report = dict(statuses=dict(counts), recent_errors=list(incidents),
                      samples=len(samples), p95_ms=samples[ceil(.95*len(samples))-1] if samples else None)
    report.update(uptime_s=int(monotonic()-started), cpu_s=round(process_time(), 2),
                  pool=engine.pool.status())
    try:
        import resource
        report["peak_rss_kib"] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    except ImportError:
        pass
    return report


async def log_summary(stop):
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=300)
        except asyncio.TimeoutError:
            report = snapshot()
            report.pop("recent_errors")
            report.update(event="process_summary", time=datetime.now(timezone.utc).isoformat())
            logger.info(json.dumps(report, separators=(",", ":")))
