from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, Request, Response
from sqlalchemy.orm import Session

from backend.cold_schemas import FinishCold, StartCold
from backend.database import get_db
from backend.models import ColdBatch
from backend.security import get_current_user, get_token_from_header
from backend.services import cold

router = APIRouter(prefix="/api/cold", tags=["Cold Brew"])
DB = Annotated[Session, Depends(get_db)]


async def owner(db: DB, response: Response, token: Annotated[str | None, Depends(get_token_from_header)]):
    response.headers["Cache-Control"] = "private, no-store"
    return (await get_current_user(db, token=token)).id


Owner = Annotated[int, Depends(owner)]


@router.get("")
def batches(db: DB, uid: Owner):
    return [cold.view(row) for row in cold.active(db, uid).order_by(ColdBatch.due_at)]


@router.put("/{key}/finish")
def finish(key: UUID, data: FinishCold, db: DB, uid: Owner):
    return cold.close(db, uid, str(key), data)


@router.delete("/{key}")
def discard(key: UUID, db: DB, uid: Owner):
    return cold.close(db, uid, str(key))


async def wake_scheduler(event):
    event.set()


@router.post("")
def start(data: StartCold, db: DB, uid: Owner, request: Request, tasks: BackgroundTasks):
    batch = cold.start(db, uid, data)
    if data.notify:
        tasks.add_task(wake_scheduler, request.app.state.cold_changed)
    return batch
