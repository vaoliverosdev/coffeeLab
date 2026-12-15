from backend.config import utc_now
from typing import Annotated, Literal
from backend.services.statistics import statistics

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.security import get_current_user, get_token_from_header

from backend.services import dashboard as service

router = APIRouter()


@router.get("/api/dashboard")
async def dashboard(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.dashboard(db, uid, utc_now())


@router.get("/api/stats")
async def stats(
    period: Literal["all", "7", "30", "90", "year"] = "all",
    method: str = Query("all", max_length=100),
    profile: str = Query("all", max_length=100),
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return statistics(db, uid, period, method, profile)
