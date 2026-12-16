from typing import Annotated, List
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.schemas import ExtractionCreate, ExtractionResponse, ExtractionResult
from backend.security import get_current_user, get_token_from_header
from backend.services import extractions as service

router = APIRouter()


@router.get("/api/extractions", response_model=List[ExtractionResponse])
async def get_extractions(
    limit: Annotated[int | None, Query(ge=1, le=100)] = None,
    offset: Annotated[int, Query(ge=0)] = 0,
    extraction_id: Annotated[int | None, Query(gt=0)] = None,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.get_extractions(db, uid, limit, offset, extraction_id)


@router.get("/api/extractions/{source_id}/repeat")
async def preview_repeat(
    source_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.preview_repeat(db, uid, source_id)


@router.post("/api/extractions", response_model=ExtractionResult)
async def record_extraction(
    ext_in: ExtractionCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    uid = (await get_current_user(db, token=authorization)).id
    return service.record_extraction(db, uid, ext_in)
