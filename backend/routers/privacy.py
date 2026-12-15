from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, SecretStr
from sqlalchemy.orm import Session

from backend.config import utc_now
from backend.credentials import verify_password
from backend.database import get_db
from backend.models import DeviceSession, User, PushDevice
from backend.security import get_current_user, get_token_from_header, hash_token, verify_google_credential
from backend.services.privacy import erase, export_rows
from usage_limits import check_auth_rate_limit

router = APIRouter(prefix="/api/auth")
DB = Annotated[Session, Depends(get_db)]
Token = Annotated[str | None, Depends(get_token_from_header)]


async def owner(db: DB, token: Token):
    return await get_current_user(db, token=token)


Owner = Annotated[User, Depends(owner)]


@router.get("/sessions")
def sessions(db: DB, token: Token, user: Owner):
    rows = db.query(DeviceSession).filter_by(user_id=user.id, version=user.session_version).filter(
        DeviceSession.expires > utc_now()).order_by(DeviceSession.created.desc())
    return [dict(id=row.key, label=row.label, current=row.key == hash_token(token),
                 created=row.created, expires=row.expires) for row in rows]


@router.delete("/sessions/{key}")
async def revoke(key: str, db: DB, token: Token, user: Owner, request: Request, response: Response):
    uid = user.id
    check_auth_rate_limit(db, request, "revoke", account=uid, limit=30)
    await get_current_user(db, token=token)
    target = db.query(DeviceSession).filter_by(user_id=uid, key=key).with_for_update().first()
    if not target:
        raise HTTPException(404, "Sessão indisponível.")
    if target.push_key:
        db.query(PushDevice).filter_by(owner=uid, key=target.push_key).delete()
    db.delete(target)
    db.commit()
    if key == hash_token(token) and request.cookies.get("cl_session") == token:
        response.delete_cookie("cl_session", path="/api")
    return {"ok": True}


@router.post("/sign-out")
async def sign_out(db: DB, token: Token, user: Owner, request: Request, response: Response):
    return await revoke(hash_token(token), db, token, user, request, response)


@router.get("/export")
async def download(db: DB, user: Owner, request: Request, token: Token):
    uid = user.id
    check_auth_rate_limit(db, request, "export", account=uid, limit=3, minutes=60)
    await get_current_user(db, token=token)
    return StreamingResponse(export_rows(db, uid), media_type="application/json",
                             headers={"Content-Disposition": 'attachment; filename="coffee-lab.json"',
                                      "Cache-Control": "private, no-store"})


class Removal(BaseModel):
    confirm: Literal["EXCLUIR"]
    password: SecretStr | None = Field(None, max_length=128)
    credential: SecretStr | None = Field(None, max_length=8192)


@router.delete("/account")
async def remove(data: Removal, db: DB, token: Token, user: Owner, request: Request, response: Response):
    uid = user.id
    check_auth_rate_limit(db, request, "erase", account=uid, limit=5, minutes=60)
    profile = await verify_google_credential(data.credential.get_secret_value()) if data.credential else None
    db.query(User).filter_by(id=uid).with_for_update().first()
    user = await get_current_user(db, token=token)
    if user.password_login_enabled:
        if not data.password or not verify_password(data.password.get_secret_value(), user.hashed_password):
            raise HTTPException(403, "Confira a senha atual.")
    elif not profile or not user.google_sub or profile["google_sub"] != user.google_sub:
        raise HTTPException(403, "Confirme com a mesma conta Google.")
    erase(db, uid)
    if request.cookies.get("cl_session") == token:
        response.delete_cookie("cl_session", path="/api")
    return {"ok": True}
