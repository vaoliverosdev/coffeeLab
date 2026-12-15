import hashlib
import secrets
from datetime import timedelta
from typing import Optional

import httpx
from fastapi import Depends, Header, HTTPException, Request, Response, status
from jose import JWTError, jwt
from sqlalchemy.orm import Session

from backend.config import get_settings
from backend.credentials import ALGORITHM, create_access_token
from backend.database import get_db
from backend.models import User, DeviceSession
from backend.config import utc_now


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_secure_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)


async def verify_google_credential(credential: str) -> dict:
    settings = get_settings()
    if not settings.google_client_id:
        raise HTTPException(status_code=400, detail="Login com Google não configurado.")

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(
                "https://oauth2.googleapis.com/tokeninfo",
                params={"id_token": credential},
            )
    except httpx.RequestError:
        raise HTTPException(503, "Login Google indisponível. Tente novamente mais tarde.") from None
    if response.status_code == 429 or response.status_code >= 500:
        raise HTTPException(503, "Login Google indisponível. Tente novamente mais tarde.")
    if response.status_code != 200:
        raise HTTPException(status_code=401, detail="Credencial do Google inválida.")

    profile = response.json()
    if profile.get("aud") != settings.google_client_id:
        raise HTTPException(status_code=401, detail="Credencial do Google não pertence a este app.")
    if profile.get("email_verified") not in ("true", True):
        raise HTTPException(status_code=401, detail="O Google não confirmou este e-mail.")

    email = str(profile.get("email") or "").lower()
    google_sub = str(profile.get("sub") or "")
    if not email or not google_sub:
        raise HTTPException(status_code=401, detail="Perfil do Google incompleto.")

    return {
        "email": email,
        "google_sub": google_sub,
        "name": str(profile.get("name") or email.split("@")[0] or "Barista"),
        "avatar_url": profile.get("picture"),
    }


def issue_session(db, user, request: Request, response: Response):
    now = utc_now()
    agent = request.headers.get("user-agent", "")
    platform = next((p for p in ("Android", "iPhone", "iPad", "Windows", "Macintosh", "Linux")
                     if p in agent), "Dispositivo")
    browser = next((name for code, name in (("Edg/", "Edge"), ("Firefox/", "Firefox"),
                   ("CriOS/", "Chrome"), ("Chrome/", "Chrome"), ("Safari/", "Safari"))
                    if code in agent), "App")
    token = create_access_token({"sub": user.email, "sv": user.session_version,
                                 "jti": secrets.token_hex(16)})
    key = hash_token(token)
    db.query(DeviceSession).filter(DeviceSession.expires <= now).delete(synchronize_session=False)
    db.add(DeviceSession(key=key, user_id=user.id, version=user.session_version,
                         label=f"{browser} · {platform}", created=now, expires=now+timedelta(days=7)))
    db.commit()
    if request.headers.get("X-Coffee-Session") == "browser":
        response.set_cookie("cl_session", token, max_age=604800, path="/api",
                            httponly=True, samesite="strict",
                            secure=get_settings().app_env == "production" or request.url.scheme == "https")
        return "browser." + key
    return token


async def get_current_user(db: Session = Depends(get_db), token: str = None):
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token ausente")
    try:
        payload = jwt.decode(
            token,
            get_settings().secret_key,
            algorithms=[ALGORITHM],
            options={"require_exp": True, "require_sub": True},
        )
        email: str = payload.get("sub")
        if email is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sessão expirada")
    user = (db.query(User).join(DeviceSession, DeviceSession.user_id == User.id)
            .filter(User.email == email, DeviceSession.key == hash_token(token),
                    DeviceSession.version == User.session_version,
                    DeviceSession.expires > utc_now()).populate_existing().first())
    version = payload.get("sv", 0)
    if user is None or type(version) is not int or version != user.session_version:
        raise HTTPException(401, "Sessão encerrada. Entre novamente.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Conta indisponível.")
    return user


def get_token_from_header(request: Request, authorization: Optional[str] = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        return None
    value = authorization[7:]
    if value.startswith("browser."):
        cookie = request.cookies.get("cl_session")
        if not cookie or not secrets.compare_digest(value.encode(), ("browser." + hash_token(cookie)).encode()):
            return None
        return cookie
    return value
