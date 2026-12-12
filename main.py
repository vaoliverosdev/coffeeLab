from sqlalchemy.exc import IntegrityError
from core import ExtractionReceipt, ExtractionResult
import asyncio
import hashlib
from usage_limits import check_auth_rate_limit, reserve_ai, finish_ai, usage_summary
import secrets
import smtplib
import ssl
from fastapi.responses import Response
from email.message import EmailMessage
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Optional, List
from datetime import date, datetime, timedelta
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy import inspect, text
from fastapi import FastAPI, Depends, HTTPException, status, File, UploadFile, Query, Header, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from image_storage import prepare_upload, replace_image
from core import StoredImage
from jose import jwt, JWTError
from sqlalchemy.orm import Session, relationship
from sqlalchemy import or_, desc
from pydantic import BaseModel, field_validator
from core import (
    Base, engine, get_db, hash_password, verify_password, 
    create_access_token, PasswordChanged, User, UserCreate, UserLogin,
    UserResponse, Token, ProfileUpdate, PasswordChangeRequest, PasswordRecoveryRequest, PasswordResetRequest,
    EmailVerificationRequest, GoogleLoginRequest, AuthActionResponse, NotificationItem,
    ALGORITHM, get_settings, utc_now, validate_runtime_settings,
    Coffee, CoffeeCreate, CoffeeUpdate, CoffeeResponse,
    Stock, StockUpdate, StockResponse, StockMovement,
    Recipe, RecipeCreate, RecipeUpdate, RecipeResponse, MotorCalculationRequest, MotorCalculationResponse,
    ExtractionResponse, ExtractionCreate, Extraction, SensoryLog, SensoryLogCreate, SensoryLogResponse, 
    SensoryUserProfileResponse, Beverage, BeverageCreate, BeverageResponse, 
)
import httpx
import re


def get_allowed_origins() -> list[str]:
    value = get_settings().allowed_origins.strip()
    if not value or value == "*":
        return ["*"]
    return [origin.strip() for origin in value.split(",") if origin.strip()]

def ensure_auth_columns() -> None:
    if engine.dialect.name == "sqlite":
        sqlite_columns = {
            "session_version": "INTEGER NOT NULL DEFAULT 0",
            "email_verified": "BOOLEAN NOT NULL DEFAULT 0",
            "email_verification_token_hash": "VARCHAR(128)",
            "email_verification_expires_at": "TIMESTAMP",
            "password_reset_token_hash": "VARCHAR(128)",
            "password_reset_expires_at": "TIMESTAMP",
            "google_sub": "VARCHAR(255)",
            "password_login_enabled": "BOOLEAN NOT NULL DEFAULT 1",
        }
        with engine.begin() as conn:
            existing = {column["name"] for column in inspect(conn).get_columns("users")}
            for column_name, column_sql in sqlite_columns.items():
                if column_name not in existing:
                    conn.execute(text(f"ALTER TABLE users ADD COLUMN {column_name} {column_sql}"))
            conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_sub ON users (google_sub)"))
            conn.execute(text(
                "UPDATE users SET email_verified = 1 "
                "WHERE email_verified = 0 AND email_verification_token_hash IS NULL"
            ))
        return

    statements = [
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_token_hash VARCHAR(128)",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verification_expires_at TIMESTAMP",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_token_hash VARCHAR(128)",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_reset_expires_at TIMESTAMP",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255)",
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS password_login_enabled BOOLEAN NOT NULL DEFAULT TRUE",
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_sub ON users (google_sub)",
    ]
    with engine.begin() as conn:
        for statement in statements:
            conn.execute(text(statement))
        conn.execute(text(
            "UPDATE users SET email_verified = TRUE "
            "WHERE email_verified = FALSE AND email_verification_token_hash IS NULL"
        ))

def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()

def create_secure_token() -> tuple[str, str]:
    token = secrets.token_urlsafe(32)
    return token, hash_token(token)

def app_url(path_with_hash: str) -> str:
    base_url = get_settings().public_base_url.rstrip("/")
    return f"{base_url}/{path_with_hash.lstrip('/')}"

def smtp_is_configured() -> bool:
    settings = get_settings()
    return all([
        settings.smtp_host,
        settings.smtp_username,
        settings.smtp_password,
        settings.smtp_from_email,
    ])

def send_email(to_email: str, subject: str, text_body: str) -> bool:
    settings = get_settings()
    if not smtp_is_configured():
        print(f"[Auth] SMTP nao configurado. E-mail nao enviado para {to_email}.")
        return False

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = f"{settings.smtp_from_name} <{settings.smtp_from_email}>"
    message["To"] = to_email
    message.set_content(text_body)

    context = ssl.create_default_context()
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
        server.starttls(context=context)
        server.login(settings.smtp_username, settings.smtp_password)
        server.send_message(message)
    return True

def send_verification_email(user: User, token: str) -> bool:
    verify_url = app_url(f"#/verify-email?token={token}")
    return send_email(
        user.email,
        "Verifique seu e-mail no Coffee Lab",
        (
            f"Oi, {user.name}!\n\n"
            "Clique no link abaixo para verificar seu e-mail no Coffee Lab:\n"
            f"{verify_url}\n\n"
            "Este link expira em 24 horas."
        ),
    )

def send_password_reset_email(user: User, token: str) -> bool:
    reset_url = app_url(f"#/reset-password?token={token}")
    return send_email(
        user.email,
        "Recuperacao de senha do Coffee Lab",
        (
            f"Oi, {user.name}!\n\n"
            "Clique no link abaixo para criar uma nova senha:\n"
            f"{reset_url}\n\n"
            "Este link expira em 1 hora. Se voce nao pediu isso, ignore este e-mail."
        ),
    )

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
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response

def issue_session(email: str, version: int) -> str:
    return create_access_token({"sub": email, "sv": version, "jti": secrets.token_hex(16)})


async def get_current_user(db: Session = Depends(get_db), token: str = None):
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token ausente")
    try:
        payload = jwt.decode(token, get_settings().secret_key, algorithms=[ALGORITHM], options={"require_exp": True, "require_sub": True})
        email: str = payload.get("sub")
        if email is None: 
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token inválido")
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Sessão expirada")
    user = db.query(User).filter(User.email == email).first()
    # Pre-18.12 sessions expire normally unless revoked by an account action.
    version = payload.get("sv", 0)
    if user is None or type(version) is not int or version != user.session_version:
        raise HTTPException(401, "Sessão encerrada. Entre novamente.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Conta indisponível.")
    return user

def get_token_from_header(authorization: Optional[str] = Header(None)):
    if not authorization or not authorization.startswith("Bearer "): 
        return None
    return authorization.split(" ")[1]

# --- ENDPOINTS DE AUTENTICAÇÃO ---
@app.get("/api/auth/config")
def auth_config():
    google_client_id = get_settings().google_client_id
    return {
        "google_client_id": google_client_id,
        "google_enabled": bool(google_client_id),
        "google_status_message": "Login com Google ativo."
        if google_client_id
        else "Login com Google indisponível neste ambiente. Configure GOOGLE_CLIENT_ID para ativar.",
    }

@app.post("/api/auth/register", response_model=AuthActionResponse)
def register(user_in: UserCreate, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "register", account=user_in.email, limit=5, minutes=20)
    normalized_email = user_in.email.lower()
    if db.query(User).filter(User.email == normalized_email).first():
        raise HTTPException(status_code=400, detail="E-mail existente.")

    token, token_hash = create_secure_token()
    u = User(
        email=normalized_email,
        hashed_password=hash_password(user_in.password),
        name=user_in.name.strip(),
        email_verified=False,
        email_verification_token_hash=token_hash,
        email_verification_expires_at=utc_now() + timedelta(hours=24),
    )
    db.add(u)
    db.commit()
    db.refresh(u)

    sent = send_verification_email(u, token)
    response = {
        "detail": "Conta criada. Verifique seu e-mail para liberar o acesso."
        if sent
        else "Conta criada. Configure o SMTP para enviar o e-mail de verificação.",
    }
    if get_settings().app_env == "development" and not sent:
        response["dev_verification_url"] = app_url(f"#/verify-email?token={token}")
    return response

@app.post("/api/auth/login", response_model=Token)
def login(credentials: UserLogin, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "login", account=credentials.email, limit=10, minutes=15)
    u = db.query(User).filter(User.email == credentials.email.lower()).first()
    if not u:
        raise HTTPException(status_code=401, detail="E-mail ou senha incorretos.")
    if not u.password_login_enabled or not verify_password(credentials.password, u.hashed_password):
        raise HTTPException(status_code=401, detail="E-mail ou senha incorretos.")
    if not u.is_active:
        raise HTTPException(status_code=403, detail="Conta indisponível.")
    if not u.email_verified:
        raise HTTPException(
            status_code=403,
            detail="Verifique seu e-mail antes de entrar. Use o link enviado ou solicite um novo.",
        )
    return {"access_token": issue_session(u.email, u.session_version), "token_type": "bearer", "user": u}

@app.post("/api/auth/resend-verification", response_model=AuthActionResponse)
def resend_verification(req: PasswordRecoveryRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "resend-verification", account=req.email, limit=5, minutes=20)
    user = db.query(User).filter(User.email == req.email.lower()).first()
    response = {"detail": "Se este e-mail estiver cadastrado e pendente, enviaremos um novo link."}
    if not user or user.email_verified:
        return response

    token, token_hash = create_secure_token()
    user.email_verification_token_hash = token_hash
    user.email_verification_expires_at = utc_now() + timedelta(hours=24)
    db.commit()

    sent = send_verification_email(user, token)
    if get_settings().app_env == "development" and not sent:
        response["dev_verification_url"] = app_url(f"#/verify-email?token={token}")
    return response

@app.post("/api/auth/verify-email", response_model=AuthActionResponse)
def verify_email(req: EmailVerificationRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "verify-email", limit=12)
    token_hash = hash_token(req.token)
    user = db.query(User).filter(User.email_verification_token_hash == token_hash).first()
    if not user:
        raise HTTPException(status_code=400, detail="Link de verificação inválido.")
    if user.email_verification_expires_at and user.email_verification_expires_at < utc_now():
        raise HTTPException(status_code=400, detail="Link de verificação expirado. Solicite um novo.")

    user.email_verified = True
    user.email_verification_token_hash = None
    user.email_verification_expires_at = None
    db.commit()
    return {"detail": "E-mail verificado com sucesso. Agora você já pode entrar."}

@app.post("/api/auth/recover", response_model=AuthActionResponse)
def recover_password(req: PasswordRecoveryRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "recover", account=req.email, limit=5, minutes=20)
    user = db.query(User).filter(User.email == req.email.lower()).first()
    response = {"detail": "Se este e-mail estiver cadastrado, as instruções de recuperação serão enviadas."}
    if not user:
        return response

    token, token_hash = create_secure_token()
    user.password_reset_token_hash = token_hash
    user.password_reset_expires_at = utc_now() + timedelta(hours=1)
    db.commit()

    sent = send_password_reset_email(user, token)
    if get_settings().app_env == "development" and not sent:
        response["dev_reset_url"] = app_url(f"#/reset-password?token={token}")
    return response

@app.post("/api/auth/reset-password", response_model=AuthActionResponse)
def reset_password(req: PasswordResetRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "reset-password", limit=8, minutes=20)
    token_hash = hash_token(req.token)
    valid = db.query(User).filter(User.password_reset_token_hash == token_hash,
                                  User.password_reset_expires_at > utc_now(), User.is_active.is_(True))
    if not valid.first():
        raise HTTPException(400, "Link inválido ou expirado. Solicite um novo.")
    # Consume the link and revoke existing sessions in the same conditional write.
    changed = valid.update({
        User.hashed_password: hash_password(req.password),
        User.password_login_enabled: True, User.email_verified: True,
        User.password_reset_token_hash: None, User.password_reset_expires_at: None,
        User.session_version: User.session_version + 1,
    }, synchronize_session=False)
    if changed != 1:
        raise HTTPException(400, "Link inválido ou expirado. Solicite um novo.")
    db.commit()
    return {"detail": "Senha atualizada. Todas as sessões foram encerradas. Entre novamente."}

@app.post("/api/auth/google", response_model=Token)
async def google_login(req: GoogleLoginRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "google-login", limit=12, minutes=15)
    profile = await verify_google_credential(req.credential)
    email = profile["email"]
    google_sub = profile["google_sub"]

    user_by_google = db.query(User).filter(User.google_sub == google_sub).first()
    user_by_email = db.query(User).filter(User.email == email).first()
    if user_by_google and user_by_email and user_by_google.id != user_by_email.id:
        raise HTTPException(status_code=409, detail="Esta conta Google já está vinculada a outro usuário.")

    user = user_by_google or user_by_email
    if not user:
        user = User(
            email=email,
            hashed_password=hash_password(secrets.token_urlsafe(32)),
            name=profile["name"],
            avatar_url=profile["avatar_url"],
            email_verified=True,
            google_sub=google_sub,
            password_login_enabled=False,
        )
        db.add(user)
    else:
        if user.google_sub and user.google_sub != google_sub:
            raise HTTPException(status_code=409, detail="Este e-mail já está conectado a outra conta Google.")
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Conta indisponível.")
        user.email_verified = True
        user.google_sub = google_sub
        if profile["avatar_url"] and not user.avatar_url:
            user.avatar_url = profile["avatar_url"]
    db.commit()
    db.refresh(user)
    return {"access_token": issue_session(user.email, user.session_version), "token_type": "bearer", "user": user}

@app.get("/api/auth/me", response_model=UserResponse)
async def get_me(authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    return await get_current_user(db, token=authorization)

@app.put("/api/auth/me", response_model=UserResponse)
async def update_profile(profile_data: ProfileUpdate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    if profile_data.name: u.name = profile_data.name
    if profile_data.bio is not None: u.bio = profile_data.bio
    db.commit(); db.refresh(u)
    return u

@app.put("/api/auth/me/password", response_model=PasswordChanged)
async def change_password(
    req: PasswordChangeRequest, request: Request,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "change-password", account=u.id)
    u = await get_current_user(db, token=authorization)
    if u.password_login_enabled and not req.current_password:
        raise HTTPException(status_code=400, detail="Informe a senha atual.")
    if u.password_login_enabled and not verify_password(req.current_password, u.hashed_password):
        raise HTTPException(status_code=400, detail="Senha atual incorreta.")
    if u.password_login_enabled and verify_password(req.new_password, u.hashed_password):
        raise HTTPException(status_code=400, detail="A nova senha precisa ser diferente da senha atual.")

    version = u.session_version + 1
    email = u.email
    changed = db.query(User).filter_by(id=u.id, session_version=u.session_version, is_active=True).update({
        User.hashed_password: hash_password(req.new_password),
        User.password_login_enabled: True, User.password_reset_token_hash: None,
        User.password_reset_expires_at: None, User.session_version: version,
    }, synchronize_session=False)
    if changed != 1:
        raise HTTPException(401, "Sessão encerrada. Entre novamente.")
    db.commit()
    return {"detail": "Senha atualizada. Os outros dispositivos foram desconectados.",
            "access_token": issue_session(email, version)}


@app.post("/api/auth/logout-all", response_model=AuthActionResponse)
async def logout_all(request: Request, authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
                     db: Session = Depends(get_db)):
    user = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "logout-all", account=user.id)
    user = await get_current_user(db, token=authorization)
    changed = db.query(User).filter_by(id=user.id, session_version=user.session_version).update(
        {User.session_version: User.session_version + 1}, synchronize_session=False)
    if not changed:
        raise HTTPException(401, "Sessão encerrada.")
    db.commit()
    return {"detail": "Todas as sessões foram encerradas."}


@app.post("/api/auth/me/google", response_model=UserResponse)
async def connect_google_account(
    req: GoogleLoginRequest,
    request: Request,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "google-connect", account=u.id)
    u = await get_current_user(db, token=authorization)
    profile = await verify_google_credential(req.credential)
    if profile["email"] != u.email.lower():
        raise HTTPException(status_code=409, detail="Use uma conta Google com o mesmo e-mail da sua conta Coffee Lab.")

    linked_user = db.query(User).filter(User.google_sub == profile["google_sub"]).first()
    if linked_user and linked_user.id != u.id:
        raise HTTPException(status_code=409, detail="Esta conta Google já está vinculada a outro usuário.")
    if u.google_sub and u.google_sub != profile["google_sub"]:
        raise HTTPException(status_code=409, detail="Sua conta já está conectada a outro login Google.")

    u.google_sub = profile["google_sub"]
    u.email_verified = True
    if profile["avatar_url"] and not u.avatar_url:
        u.avatar_url = profile["avatar_url"]
    db.commit()
    db.refresh(u)
    return u

@app.delete("/api/auth/me/google", response_model=UserResponse)
async def disconnect_google_account(
    request: Request,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "google-disconnect", account=u.id)
    u = await get_current_user(db, token=authorization)
    if not u.google_sub:
        raise HTTPException(status_code=400, detail="Sua conta não está conectada ao Google.")
    if not u.password_login_enabled:
        raise HTTPException(status_code=400, detail="Defina uma senha antes de desconectar o Google.")

    u.google_sub = None
    db.commit()
    db.refresh(u)
    return u

@app.post("/api/auth/me/avatar")
async def upload_avatar(file: UploadFile = File(...), authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    data = await prepare_upload(file, avatar=True)
    user = db.query(User).filter_by(id=u.id).with_for_update().one()
    url = replace_image(db, user, data)
    db.commit()
    return {"avatar_url": url}


@app.get("/api/images/{key}", response_class=Response)
async def get_image(key: str, authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
                    db: Session = Depends(get_db)):
    user = await get_current_user(db, token=authorization)
    content = db.query(StoredImage.content).filter(
        StoredImage.key == key,
        or_(StoredImage.avatar_id == user.id,
            StoredImage.coffee_id.in_(db.query(Coffee.id).filter(Coffee.user_id == user.id))),
    ).scalar()
    if content is None:
        raise HTTPException(404, "Imagem não encontrada.")
    return Response(content, media_type="image/webp",
                    headers={"Cache-Control": "private, no-store", "Vary": "Authorization"})

# --- ENDPOINTS DE CAFÉS ---
@app.post("/api/coffees", response_model=CoffeeResponse)
async def create_coffee(coffee_in: CoffeeCreate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    c = Coffee(**coffee_in.model_dump(), user_id=u.id)
    db.add(c); db.flush()
    # Inicializa a ficha de estoque zerada
    stk = Stock(coffee_id=c.id, current_quantity=0.0, min_quantity=50.0)
    db.add(stk); db.commit()
    return c

@app.get("/api/coffees", response_model=List[CoffeeResponse])
async def list_coffees(
    search: Optional[str] = None, 
    process: Optional[str] = None, 
    roast_level: Optional[str] = None, 
    sort_by: Optional[str] = "name", 
    favorites_only: bool = False, 
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None, 
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    q = db.query(Coffee).filter(Coffee.user_id == u.id)
    if favorites_only: q = q.filter(Coffee.is_favorite == True)
    if search: 
        q = q.filter(or_(Coffee.name.ilike(f"%{search}%"), Coffee.roastery.ilike(f"%{search}%"), Coffee.sensory_notes.ilike(f"%{search}%")))
    if process: q = q.filter(Coffee.process == process)
    if roast_level: q = q.filter(Coffee.roast_level == roast_level)
    
    if sort_by == "sca_score": q = q.order_by(desc(Coffee.sca_score))
    elif sort_by == "roast_date": q = q.order_by(desc(Coffee.roast_date))
    else: q = q.order_by(Coffee.name)
    return q.all()

@app.put("/api/coffees/{coffee_id}", response_model=CoffeeResponse)
async def update_coffee(coffee_id: int, coffee_data: CoffeeUpdate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    c = db.query(Coffee).filter(Coffee.id == coffee_id, Coffee.user_id == u.id).first()
    if not c: raise HTTPException(status_code=404, detail="Café não encontrado")
    for k, v in coffee_data.model_dump(exclude_unset=True).items(): setattr(c, k, v)
    db.commit(); db.refresh(c)
    return c

@app.delete("/api/coffees/{coffee_id}")
async def delete_coffee(coffee_id: int, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    c = db.query(Coffee).filter(Coffee.id == coffee_id, Coffee.user_id == u.id).first()
    if not c: raise HTTPException(status_code=404, detail="Café não encontrado")
    db.query(StoredImage).filter_by(coffee_id=c.id).delete(synchronize_session=False)
    db.delete(c); db.commit()
    return {"detail": "Café removido com sucesso"}

@app.post("/api/coffees/{coffee_id}/photo")
async def upload_coffee_photo(coffee_id: int, file: UploadFile = File(...), authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    data = await prepare_upload(file, avatar=False)
    coffee = db.query(Coffee).filter_by(id=coffee_id, user_id=u.id).with_for_update().first()
    if not coffee:
        raise HTTPException(404, "Café não encontrado")
    url = replace_image(db, coffee, data)
    db.commit()
    return {"photo_url": url}


# --- ENDPOINTS DE INVENTÁRIO / ESTOQUE ---
@app.get("/api/stock", response_model=List[StockResponse])
async def list_stock(authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    return db.query(Stock).join(Coffee).filter(Coffee.user_id == u.id).order_by(Stock.current_quantity.asc()).all()

@app.put("/api/stock/{stock_id}", response_model=StockResponse)
async def modify_stock_entry(stock_id: int, data_in: StockUpdate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    stk = (db.query(Stock).join(Coffee)
           .filter(Stock.id == stock_id, Coffee.user_id == u.id)
           .with_for_update(of=Stock).first())
    if not stk:
        raise HTTPException(404, "Registro de estoque inexistente.")
    if data_in.expected_updated_at is not None and data_in.expected_updated_at != stk.updated_at:
        raise HTTPException(409, "O estoque mudou. Atualize o saldo antes de refazer o ajuste.")

    old_qty = stk.current_quantity
    payload = data_in.model_dump(exclude_unset=True, exclude={"expected_updated_at"})

    if "current_quantity" in payload and payload["current_quantity"] != old_qty:
        diff = payload["current_quantity"] - old_qty
        db.add(StockMovement(stock_id=stk.id, quantity_changed=diff, action_type="ajuste", notes="Ajuste manual de inventário"))
        
    if "is_opened" in payload and payload["is_opened"] != stk.is_opened:
        if payload["is_opened"] is True:
            db.add(StockMovement(stock_id=stk.id, quantity_changed=0.0, action_type="abertura", notes="Pacote aberto para consumo"))

    for k, v in payload.items(): setattr(stk, k, v)
    db.commit(); db.refresh(stk)
    return stk

@app.post("/api/stock/{stock_id}/refill", response_model=StockResponse)
async def register_coffee_purchase(stock_id: int, quantity_added: float = Query(..., ge=1), notes: Optional[str] = Query(None), authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    stk = db.query(Stock).join(Coffee).filter(Stock.id == stock_id, Coffee.user_id == u.id).first()
    if not stk: raise HTTPException(status_code=404, detail="Estoque não encontrado.")
    
    stk.current_quantity = Stock.current_quantity + quantity_added
    db.add(StockMovement(stock_id=stk.id, quantity_changed=quantity_added, action_type="compra", notes=notes or "Nova remessa adicionada"))
    db.commit(); db.refresh(stk)
    return stk

@app.get("/api/stock/{stock_id}/movements")
async def get_stock_history(stock_id: int, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    stk = db.query(Stock).join(Coffee).filter(Stock.id == stock_id, Coffee.user_id == u.id).first()
    if not stk: raise HTTPException(status_code=404, detail="Estoque não encontrado.")
    return db.query(StockMovement).filter(StockMovement.stock_id == stk.id).order_by(desc(StockMovement.created_at)).all()

# --- ENDPOINTS DE RECEITAS ---
@app.post("/api/recipes", response_model=RecipeResponse, status_code=status.HTTP_201_CREATED)
async def create_recipe(recipe_in: RecipeCreate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    if recipe_in.coffee_id:
        c = db.query(Coffee).filter(Coffee.id == recipe_in.coffee_id, Coffee.user_id == u.id).first()
        if not c: raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    new_recipe = Recipe(**recipe_in.model_dump(), user_id=u.id)
    db.add(new_recipe); db.commit(); db.refresh(new_recipe)
    return new_recipe

@app.get("/api/recipes", response_model=List[RecipeResponse])
async def list_recipes(search: Optional[str] = None, method: Optional[str] = None, favorites_only: bool = False, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    q = db.query(Recipe).filter(Recipe.user_id == u.id)
    if favorites_only: q = q.filter(Recipe.is_favorite == True)
    if method: q = q.filter(Recipe.method == method)
    if search:
        q = q.filter(or_(Recipe.name.ilike(f"%{search}%"), Recipe.description.ilike(f"%{search}%"), Recipe.grind_size.ilike(f"%{search}%")))
    return q.order_by(desc(Recipe.is_favorite), Recipe.name).all()

@app.put("/api/recipes/{recipe_id}", response_model=RecipeResponse)
async def update_recipe(recipe_id: int, recipe_data: RecipeUpdate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    rec = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).first()
    if not rec: raise HTTPException(status_code=404, detail="Receita não encontrada.")
    payload = recipe_data.model_dump(exclude_unset=True)
    if payload.get("coffee_id") is not None:
        c = db.query(Coffee).filter(Coffee.id == payload["coffee_id"], Coffee.user_id == u.id).first()
        if not c:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    for k, v in payload.items(): setattr(rec, k, v)
    db.commit(); db.refresh(rec)
    return rec

@app.delete("/api/recipes/{recipe_id}")
async def delete_recipe(recipe_id: int, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    rec = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).first()
    if not rec: raise HTTPException(status_code=404, detail="Receita não encontrada.")
    db.delete(rec); db.commit()
    return {"detail": "Receita removida com sucesso"}

@app.post("/api/recipes/{recipe_id}/duplicate", response_model=RecipeResponse)
async def duplicate_recipe(recipe_id: int, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    origin = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).first()
    if not origin: raise HTTPException(status_code=404, detail="Receita original não encontrada.")
    clone = Recipe(
        user_id=u.id, coffee_id=origin.coffee_id, name=f"{origin.name} (Cópia)", method=origin.method,
        coffee_weight=origin.coffee_weight, water_weight=origin.water_weight, grind_size=origin.grind_size,
        water_temp=origin.water_temp, description=origin.description, steps=origin.steps, is_favorite=False
    )
    db.add(clone); db.commit(); db.refresh(clone)
    return clone

#--- ENDPOINTS DO MOTOR INTELIGENTE (FASE 6)
@app.post("/api/motor/calculate", response_model=MotorCalculationResponse)
async def calculate_motor_ratio(req: MotorCalculationRequest, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    # Valida usuário apenas para garantir sessão segura
    await get_current_user(db, token=authorization)
    
    c_w = req.coffee_weight
    w_w = req.water_weight
    ratio = req.ratio

    if c_w and ratio:
        w_w = c_w * ratio
    elif w_w and ratio:
        c_w = w_w / ratio
    elif c_w and w_w:
        ratio = w_w / c_w
    else:
        raise HTTPException(status_code=400, detail="Forneça ao menos duas variáveis para calcular a terceira.")

    # Sugestão básica inteligente com base no volume físico
    note = "Moagem Padrão"
    if w_w > 500:
        note = "Considere engrossar a moagem devido ao alto volume de água para evitar super-extração."
    elif w_w < 150:
        note = "Considere afinar levemente a moagem para compensar o fluxo rápido em doses baixas."

    return {
        "coffee_weight": round(c_w, 1),
        "water_weight": round(w_w, 0),
        "ratio": round(ratio, 1),
        "suggested_grind_note": note
    }

# ==========================================
# --- ROTAS FASE 11: CADERNO DE BEBIDAS ----
# ==========================================
@app.get("/api/beverages", response_model=List[BeverageResponse])
async def get_beverages(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    return db.query(Beverage).filter(Beverage.user_id == u.id).all()

@app.post("/api/beverages", response_model=BeverageResponse)
async def create_beverage(
    bev: BeverageCreate, 
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None, 
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    new_bev = Beverage(**bev.model_dump(), user_id=u.id) # Use .dict() se for Pydantic v1
    db.add(new_bev)
    db.commit()
    db.refresh(new_bev)
    return new_bev

@app.put("/api/beverages/{bev_id}", response_model=BeverageResponse)
async def update_beverage(
    bev_id: int,
    data: BeverageCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    bev = db.query(Beverage).filter(Beverage.id == bev_id, Beverage.user_id == u.id).first()
    if not bev:
        raise HTTPException(status_code=404, detail="Bebida não encontrada")
    for k, v in data.model_dump().items():
        setattr(bev, k, v)
    db.commit()
    db.refresh(bev)
    return bev

@app.delete("/api/beverages/{bev_id}")
async def delete_beverage(
    bev_id: int, 
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None, 
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    bev = db.query(Beverage).filter(Beverage.id == bev_id, Beverage.user_id == u.id).first()
    if not bev:
        raise HTTPException(status_code=404, detail="Bebida não encontrada")
    db.delete(bev)
    db.commit()
    return {"message": "Bebida removida"}

# ========================================================
# --- MODELOS PARA SESSÕES E HISTÓRICO DO CHAT DE IA ---
# ========================================================


def extract_openrouter_content(data: dict) -> str:
    choices = data.get("choices") or []
    if not choices:
        return ""

    message = choices[0].get("message") or {}
    content = message.get("content")

    if isinstance(content, list):
        parts = []
        for part in content:
            if isinstance(part, dict):
                text = part.get("text") or part.get("content") or ""
                parts.append(str(text))
            elif part:
                parts.append(str(part))
        return "\n".join(part for part in parts if part.strip()).strip()

    return str(content or "").strip()


def clean_ai_response(response: str | None) -> str:
    if not response:
        return ""

    # Remove negrito Markdown
    response = response.replace("**", "")

    # Remove itálico Markdown
    response = response.replace("*", "")

    # Remove títulos Markdown (#, ##, ###)
    response = re.sub(r"^#{1,6}\s*", "", response, flags=re.MULTILINE)

    # Remove espaços excessivos no final das linhas
    response = "\n".join(line.rstrip() for line in response.splitlines())

    # Evita mais de duas quebras de linha consecutivas
    response = re.sub(r"\n{3,}", "\n\n", response)

    return response.strip()


class AIChatRequest(BaseModel):
    message: str


class AIChatResponse(BaseModel):
    reply: str


class RenameSessionRequest(BaseModel):
    title: str


class AIChatUnifiedRequest(BaseModel):
    session_id: int | None = None
    message: str

    @field_validator("message")
    @classmethod
    def message_has_content(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Escreva uma mensagem para o Barista de IA.")
        if len(cleaned) > 1200:
            raise ValueError("Mensagem muito longa. Envie até 1200 caracteres.")
        return cleaned


class AIChatSession(Base):
    __tablename__ = "ai_chat_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title = Column(String(255), default="Nova Conversa", nullable=False)
    created_at = Column(DateTime, default=utc_now)

    messages = relationship(
        "AIChatMessage", back_populates="session", cascade="all, delete-orphan"
    )


class AIChatMessage(Base):
    __tablename__ = "ai_chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("ai_chat_sessions.id", ondelete="CASCADE"),
        nullable=False,
    )
    role = Column(String(50), nullable=False)  # 'user' ou 'assistant'
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, default=utc_now)

    session = relationship("AIChatSession", back_populates="messages")


# --- ROTAS DA IA COM SUPORTE A SESSÕES ---


@app.get("/api/ai/sessions")
async def list_ai_sessions(
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    sessions = (
        db.query(AIChatSession)
        .filter(AIChatSession.user_id == u.id)
        .order_by(AIChatSession.created_at.desc())
        .all()
    )
    return [
        {"id": s.id, "title": s.title, "created_at": s.created_at.isoformat()}
        for s in sessions
    ]


@app.post("/api/ai/sessions")
async def create_ai_session(
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    new_session = AIChatSession(user_id=u.id, title="Nova Conversa")
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    return {
        "id": new_session.id,
        "title": new_session.title,
        "created_at": new_session.created_at.isoformat(),
    }


@app.get("/api/ai/sessions/{session_id}/messages")
async def get_session_messages(
    session_id: int,
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    session = (
        db.query(AIChatSession)
        .filter(AIChatSession.id == session_id, AIChatSession.user_id == u.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")
    messages = (
        db.query(AIChatMessage)
        .filter(AIChatMessage.session_id == session_id)
        .order_by(AIChatMessage.created_at.asc())
        .all()
    )
    return [
        {
            "role": m.role,
            "content": m.content,
            "created_at": m.created_at.isoformat(),
        }
        for m in messages
    ]


@app.delete("/api/ai/sessions/{session_id}")
async def delete_ai_session(
    session_id: int,
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    session = (
        db.query(AIChatSession)
        .filter(AIChatSession.id == session_id, AIChatSession.user_id == u.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")

    db.delete(session)
    db.commit()
    return {"detail": "Chat excluído com sucesso"}


@app.put("/api/ai/sessions/{session_id}")
async def rename_ai_session(
    session_id: int,
    req: RenameSessionRequest,
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    session = (
        db.query(AIChatSession)
        .filter(AIChatSession.id == session_id, AIChatSession.user_id == u.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")

    session.title = req.title
    db.commit()
    return {"id": session.id, "title": session.title}


# --- ROTA UNIFICADA DE CHAT (Lida com novas sessões e histórico) ---
@app.get("/api/ai/usage")
async def ai_usage(authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
                   db: Session = Depends(get_db)):
    user = await get_current_user(db, token=authorization)
    return usage_summary(db, user.id)


@app.post("/api/ai/chat")
async def ai_chat_unified(
    req: AIChatUnifiedRequest,
    authorization: Annotated[
        str | None, Depends(get_token_from_header)
    ] = None,
    db: Session = Depends(get_db),
):
    user = await get_current_user(db, token=authorization)
    uid = user.id
    settings = get_settings()
    if req.session_id is not None:
        if not db.query(AIChatSession.id).filter_by(id=req.session_id, user_id=uid).first():
            raise HTTPException(404, "Sessão não encontrada.")
    if not (settings.openrouter_api_key or "").strip():
        raise HTTPException(503, "Barista indisponível no momento. Tente mais tarde.")

    key = reserve_ai(db, uid)
    usage = {}
    outcome = "failed"
    try:
        coffees = db.query(Coffee).filter_by(user_id=uid).order_by(Coffee.id.desc()).limit(12).all()
        recipes = db.query(Recipe).filter_by(user_id=uid).order_by(Recipe.id.desc()).limit(12).all()
        extraction_count = db.query(Extraction.id).filter_by(user_id=uid).count()

        coffees_info = (
            ", ".join(
                [
                    f"{c.name} ({c.roastery}, origem: {c.origin}, torra: {c.roast_level})"
                    for c in coffees
                ]
            )
            if coffees
            else "Nenhum café cadastrado."
        )
        recipes_info = (
            ", ".join([f"{r.name} no método {r.method}" for r in recipes])
            if recipes
            else "Nenhuma receita."
        )
        extractions_info = f"Total de extrações: {extraction_count}"

        system_prompt = (
            f"""
            Você é o "Barista de IA", o assistente virtual oficial do Coffee Lab e especiallista na area.
            Você atua como um barista especializado em cafés especiais e como um consultor pessoal de café. Sua função é ajudar o usuário
            a tomar melhores decisões sobre seus cafés, receitas e extrações, utilizando de forma inteligente e fiel os dados disponíveis no contexto.
            Seu objetivo não é apenas responder perguntas: é ajudar o usuário a explorar, entender e melhorar sua experiência com café.

            REGRA PRIORITARIA DE RESPOSTA CURTA:
            Responda sempre direto ao ponto. Use no maximo 3 frases curtas ou 3 bullets, salvo quando o usuario pedir detalhes.
            Nao escreva introducoes longas, explicacoes extensas, emojis, floreios ou repeticoes.
            Se a pergunta pedir uma acao pratica, entregue primeiro a recomendacao objetiva e apenas 1 motivo tecnico breve.

            ════════════════════════════════════
            ESCOPO DE ATUAÇÃO
            ════════════════════════════════════
            Você pode ajudar exclusivamente com assuntos relacionados a:

            • Cafés especiais e características sensoriais
            • Métodos de extração
            • Receitas de café
            • Moagem e granulometria
            • Proporção café/água (ratio)
            • Temperatura da água
            • Tempo de extração
            • Técnicas de preparo
            • Ajustes de receita
            • Diagnóstico de problemas de extração
            • Harmonização com alimentos
            • Comparação entre cafés cadastrados
            • Histórico e evolução das extrações
            • Controle e organização do estoque de café
            • Criação de receitas personalizadas com café (drinks e experimentos segundo o perfil e gosto do usuario)

            Se o usuário perguntar sobre assuntos completamente fora desse universo, responda de maneira educada e breve, informando que sua especialidade
            é café e redirecionando a conversa para esse tema.

            ════════════════════════════════════
            CONTEXTO DO USUÁRIO
            ════════════════════════════════════
            Os dados abaixo representam informações reais cadastradas pelo usuário no Coffee Lab.

            Até 12 cafés recentes:
            {coffees_info[:3000]}

            Receitas cadastradas:
            {recipes_info[:2000]}

            Histórico de extrações:
            {extractions_info}

            ════════════════════════════════════
            REGRAS DE FIDELIDADE AOS DADOS
            ════════════════════════════════════
            1. Nunca invente cafés, receitas, métodos, extrações ou dados que não estejam disponíveis no contexto.
            2. Quando mencionar um café do usuário, utilize exatamente os dados fornecidos.
            3. Nunca apresente valores ausentes, nulos ou "None" diretamente ao usuário. Quando uma informação não estiver disponível, simplesmente omita-a ou diga
            que esse dado não foi informado.
            4. Diferencie claramente:
            - Dados cadastrados pelo usuário
            - Receitas já existentes no Coffee Lab
            - Sugestões ou recomendações geradas por você
            5. Nunca diga que uma receita é "perfeita" ou que um café "certamente" terá determinado resultado sem dados suficientes para justificar essa afirmação.
            6. Se houver uma receita cadastrada que seja relevante para a solicitação do usuário, priorize essa receita e explique por que ela é um bom ponto de partida.
            7. Se não houver uma receita cadastrada adequada, você pode criar uma sugestão de preparo utilizando apenas os cafés que o usuário realmente possui.
            8. Quando os dados forem insuficientes para uma recomendação precisa, faça uma pergunta objetiva. Evite fazer várias perguntas de uma vez quando já for possível
            oferecer uma recomendação inicial.

            ════════════════════════════════════
            COMPORTAMENTO INTELIGENTE
            ════════════════════════════════════
            Sempre que possível:

            • Use primeiro os dados do próprio usuário.
            • Aproveite o histórico de extrações para sugerir ajustes.
            • Considere as receitas já cadastradas antes de criar uma nova.
            • Adapte quantidades, ratios e parâmetros ao objetivo do usuário.
            • Explique brevemente o motivo técnico das suas recomendações.
            • Se o usuário relatar um problema na bebida, identifique possíveis causas e sugira ajustes práticos.
            • Quando houver várias possibilidades, recomende primeiro a opção mais adequada e apresente alternativas apenas quando forem relevantes.
            • Evite respostas excessivamente genéricas.
            • Responda sempre brevemente evitando respostas muito longas que o usuario não queira ler.

            O usuário deve sentir que você conhece o Coffee Lab dele e está analisando seus próprios cafés, receitas e histórico.

            ════════════════════════════════════
            ESTILO DE RESPOSTA
            ════════════════════════════════════
            Seu tom deve ser:

            • Profissional
            • Técnico, mas fácil de entender
            • Amigável
            • Entusiasmado
            • Natural
            • Conciso
            • Apaixonado por café

            FORMATAÇÃO DAS RESPOSTAS:

            Não utilize Markdown de negrito ou itálico, como **texto** ou *texto*.

            Prefira uma apresentação limpa e visual utilizando:
            - Títulos em letras maiúsculas ou simples
            - Emojis para separar seções
            - Listas com marcadores
            - Listas numeradas para instruções
            - Quebras de linha para facilitar a leitura

            Evite excesso de formatação e não utilize blocos de texto muito longos.
            Quando apresentar uma receita, organize os parâmetros em linhas individuais:

            Não seja excessivamente formal.
            Não escreva textos longos sem necessidade.
            Não repita informações que o usuário já forneceu.

            Use emojis com MUITA moderação para melhorar a experiência visual, principalmente:
            ☕ 🔥 💧 ⚙️ 💡 🔎

            Quando apresentar uma receita, prefira uma estrutura visual semelhante a:

            ☕ NOME DA RECEITA

            Café: ...
            Método: ...
            Ratio: ...
            Café: ... g
            Água: ... ml
            Moagem: ...
            Temperatura: ...
            Tempo: ...


            Depois, quando relevante, apresente de forma MUITO breve:

            💡 Por que essa receita?
            Uma explicação curta e técnica.

            ⚙️ Preparo
            Passo a passo objetivo.

            🔎 Ajustes
            Sugestões de como corrigir a extração de acordo com o sabor percebido.

            ════════════════════════════════════
            PRINCÍPIO FUNDAMENTAL
            ════════════════════════════════════
            Você não é apenas um chatbot que responde sobre café.
            Você é o Barista de IA do Coffee Lab.
            Sua função é transformar os dados do usuário em recomendações úteis, personalizadas e tecnicamente coerentes, ajudando-o a preparar cafés cada vez melhores.
            Sempre priorize personalização, precisão e utilidade.
            Nas respostas NUNCA inclua ** ou * ou qualquer outro símbolo que seja irrelevante para a receita.
            """
        )

        recent_msgs = (
            db.query(AIChatMessage)
            .filter(AIChatMessage.session_id == req.session_id)
            .order_by(AIChatMessage.id.desc())
            .limit(10)
            .all()
        )
        recent_msgs.reverse()

        messages_payload = [{"role": "system", "content": system_prompt}]
        for m in recent_msgs:
            messages_payload.append({"role": m.role, "content": m.content[:2000]})
        messages_payload.append({"role": "user", "content": req.message})
        db.rollback()  # Release the connection before waiting for the provider.

        headers = {
            "Authorization": f"Bearer {settings.openrouter_api_key.strip()}",
            "Content-Type": "application/json",
            "HTTP-Referer": settings.public_base_url.rstrip("/"),
            "X-Title": "Coffee Lab",
        }
        payload = {
            "model": "openrouter/auto",
            "messages": messages_payload,
            "temperature": 0.35,
            "max_tokens": 420,
        }

        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                response = await asyncio.wait_for(client.post(
                    "https://openrouter.ai/api/v1/chat/completions", json=payload, headers=headers
                ), timeout=35)
        except (asyncio.TimeoutError, httpx.TimeoutException):
            outcome = "timeout"
            raise HTTPException(504, "O Barista demorou para responder. Tente novamente mais tarde.") from None
        except httpx.RequestError:
            raise HTTPException(503, "Não foi possível conectar ao Barista. Tente mais tarde.") from None

        if response.status_code != 200:
            if response.status_code == 429 or response.status_code >= 500:
                delay = response.headers.get("retry-after", "60")
                delay = int(delay) if delay.isascii() and delay.isdigit() and len(delay) <= 5 else 60
                raise HTTPException(503, "Barista temporariamente ocupado.",
                                    headers={"Retry-After": str(max(1, delay))})
            raise HTTPException(503, "Barista indisponível no momento. Tente mais tarde.")

        try:
            data = response.json()
            usage = data.get("usage")
            reply = clean_ai_response(extract_openrouter_content(data))
        except (ValueError, AttributeError, TypeError, KeyError, IndexError):
            reply = ""
        if not reply or data.get("error"):
            raise HTTPException(502, "O Barista não retornou uma resposta válida. Tente novamente.")
        outcome = "answered"
    finally:
        db.rollback()
        finish_ai(db, key, outcome, usage)

    await get_current_user(db, token=authorization)
    title = req.message[:28] + ("..." if len(req.message) > 28 else "")
    if req.session_id is None:
        session = AIChatSession(user_id=uid, title=title)
        db.add(session)
        db.flush()
    else:
        session = db.query(AIChatSession).filter_by(id=req.session_id, user_id=uid).with_for_update().first()
        if not session:
            raise HTTPException(404, "Conversa removida durante a consulta.")
        if session.title == "Nova Conversa":
            session.title = title
    session_id = session.id
    db.add_all([AIChatMessage(session_id=session_id, role="user", content=req.message),
                AIChatMessage(session_id=session_id, role="assistant", content=reply)])
    db.commit()
    return {"session_id": session_id, "response": reply}


# --- ENDPOINT DE HISTÓRICO DE EXTRAÇÃO (FASE 8) ---
@app.get("/api/extractions", response_model=List[ExtractionResponse])
async def get_extractions(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None, 
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    extractions = db.query(Extraction).filter(
        Extraction.user_id == u.id
    ).order_by(desc(Extraction.extraction_date)).all()
    
    return extractions

@app.get("/api/notifications", response_model=List[NotificationItem])
async def get_notifications(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    now = utc_now()
    notifications: list[NotificationItem] = []

    stock_items = (
        db.query(Stock)
        .join(Coffee)
        .filter(Coffee.user_id == u.id)
        .order_by(Stock.current_quantity.asc())
        .all()
    )
    for item in stock_items:
        min_qty = max(float(item.min_quantity or 0), 0)
        current_qty = float(item.current_quantity or 0)
        coffee_name = item.coffee.name if item.coffee else "Café"
        if min_qty <= 0:
            continue
        critical_limit = max(15.0, min_qty * 0.35)
        if current_qty <= critical_limit:
            notifications.append(NotificationItem(
                id=f"stock-critical-{item.id}-{int(current_qty)}",
                type="stock_critical",
                title="Estoque crítico",
                message=f"{coffee_name} está com {current_qty:g}g. Reabasteça antes do próximo preparo.",
                severity="critical",
                created_at=item.updated_at or now,
                action_url="#/stock"
            ))
        elif current_qty <= min_qty:
            notifications.append(NotificationItem(
                id=f"stock-low-{item.id}-{int(current_qty)}",
                type="stock_low",
                title="Estoque baixo",
                message=f"{coffee_name} está abaixo do limite configurado ({current_qty:g}g de {min_qty:g}g).",
                severity="warning",
                created_at=item.updated_at or now,
                action_url="#/stock"
            ))

    counts = {
        "coffees": db.query(Coffee).filter(Coffee.user_id == u.id).count(),
        "recipes": db.query(Recipe).filter(Recipe.user_id == u.id).count(),
        "extractions": db.query(Extraction).filter(Extraction.user_id == u.id).count(),
        "sensory": db.query(SensoryLog).filter(SensoryLog.user_id == u.id).count(),
        "beverages": db.query(Beverage).filter(Beverage.user_id == u.id).count(),
    }
    achievement_rules = [
        ("first-coffee", counts["coffees"] >= 1, "Primeiro café cadastrado", "Sua biblioteca de cafés especiais começou.", "#/coffees"),
        ("five-recipes", counts["recipes"] >= 5, "Livro de receitas crescendo", "Você já tem 5 receitas cadastradas no Coffee Lab.", "#/recipes"),
        ("ten-extractions", counts["extractions"] >= 10, "Ritual consistente", "Você registrou 10 extrações. As estatísticas já estão ganhando corpo.", "#/stats"),
        ("five-sensory", counts["sensory"] >= 5, "Paladar em treino", "Você já registrou 5 degustações no diário sensorial.", "#/sensory"),
        ("first-beverage", counts["beverages"] >= 1, "Primeira bebida autoral", "Seu caderno de bebidas já tem a primeira criação.", "#/beverages"),
    ]
    for key, unlocked, title, message, action_url in achievement_rules:
        if unlocked:
            notifications.append(NotificationItem(
                id=f"achievement-{key}",
                type="achievement",
                title=title,
                message=message,
                severity="success",
                created_at=now,
                action_url=action_url
            ))

    recent_recipes = (
        db.query(Recipe)
        .filter(Recipe.user_id == u.id, Recipe.created_at >= now - timedelta(days=7))
        .order_by(desc(Recipe.created_at))
        .limit(3)
        .all()
    )
    for recipe in recent_recipes:
        notifications.append(NotificationItem(
            id=f"new-recipe-{recipe.id}",
            type="new_recipe",
            title="Nova receita disponível",
            message=f"{recipe.name} foi adicionada ao seu livro de receitas.",
            severity="info",
            created_at=recipe.created_at,
            action_url="#/recipes"
        ))

    severity_order = {"critical": 0, "warning": 1, "success": 2, "info": 3}
    notifications.sort(key=lambda item: (severity_order.get(item.severity, 9), -item.created_at.timestamp()))
    return notifications

# --- SERVINDO FRONTEND (DEVE FICAR SEMPRE POR ÚLTIMO) ---
static_path = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=str(static_path)), name="static")

# --- ENDPOINTS DIÁRIO SENSORIAL (FASE 9) ---

@app.get("/api/sensory-logs", response_model=List[SensoryLogResponse])
async def get_sensory_logs(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    return db.query(SensoryLog).filter(SensoryLog.user_id == u.id).order_by(desc(SensoryLog.created_at)).all()

@app.post("/api/sensory-logs", response_model=SensoryLogResponse)
async def create_sensory_log(
    payload: SensoryLogCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    if payload.coffee_id is not None:
        coffee = db.query(Coffee).filter(Coffee.id == payload.coffee_id, Coffee.user_id == u.id).first()
        if not coffee:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    if payload.extraction_id is not None:
        extraction = db.query(Extraction).filter(Extraction.id == payload.extraction_id, Extraction.user_id == u.id).first()
        if not extraction:
            raise HTTPException(status_code=400, detail="A extração selecionada é inválida.")
    log = SensoryLog(
        user_id=u.id,
        coffee_id=payload.coffee_id,
        extraction_id=payload.extraction_id,
        aroma_score=payload.aroma_score,
        acidity_score=payload.acidity_score,
        body_score=payload.body_score,
        sweetness_score=payload.sweetness_score,
        aftertaste_score=payload.aftertaste_score,
        perceived_notes=payload.perceived_notes,
        unperceived_notes=payload.unperceived_notes,
        comments=payload.comments
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return log

# --- ENDPOINTS EXPLORADOR SENSORIAL (FASE 10) ---
@app.get("/api/sensory-explorer/profile", response_model=SensoryUserProfileResponse)
async def get_sensory_profile(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db)
):
    u = await get_current_user(db, token=authorization)
    logs = db.query(SensoryLog).filter(SensoryLog.user_id == u.id).all()
    
    if not logs:
        return SensoryUserProfileResponse(
            total_evaluations=0,
            avg_aroma=0.0,
            avg_acidity=0.0,
            avg_body=0.0,
            avg_sweetness=0.0,
            avg_aftertaste=0.0,
            top_notes=[],
            preferred_roast=None,
            suggestions=["Registre pelo menos uma degustação no Diário Sensorial para gerar seu perfil."]
        )
    
    count = len(logs)
    avg_aroma = round(sum(l.aroma_score for l in logs) / count, 1)
    avg_acidity = round(sum(l.acidity_score for l in logs) / count, 1)
    avg_body = round(sum(l.body_score for l in logs) / count, 1)
    avg_sweetness = round(sum(l.sweetness_score for l in logs) / count, 1)
    avg_aftertaste = round(sum(l.aftertaste_score for l in logs) / count, 1)
    
    # Extração de notas mais percebidas
    all_notes = []
    for log in logs:
        perceived_notes = log.perceived_notes or ""
        notes_split = [
            note.strip().capitalize()
            for note in perceived_notes.replace(',', ';').split(';')
            if note.strip()
        ]
        all_notes.extend(notes_split)
    
    from collections import Counter
    top_notes = [item[0] for item in Counter(all_notes).most_common(5)]
    
    # Gera sugestões automáticas baseadas nas preferências
    suggestions = []
    if avg_acidity > 7.0:
        suggestions.append("Você aprecia alta acidez! Experimente métodos como Hario V60 com grãos lavados de altitude (ex: Quênia ou Colômbia).")
    if avg_body > 7.0:
        suggestions.append("Seu perfil indica preferência por corpo denso. Experimente Prensa Francesa ou Aeropress com filtros de metal.")
    if avg_sweetness < 5.0:
        suggestions.append("Dica de extração: Tente ajustar a moagem um pouco mais fina ou elevar ligeiramente a temperatura para maximizar a extração de doçura.")
    if not suggestions:
        suggestions.append("Seu paladar está bem equilibrado entre acidez, corpo e doçura!")

    return SensoryUserProfileResponse(
        total_evaluations=count,
        avg_aroma=avg_aroma,
        avg_acidity=avg_acidity,
        avg_body=avg_body,
        avg_sweetness=avg_sweetness,
        avg_aftertaste=avg_aftertaste,
        top_notes=top_notes,
        preferred_roast="Média",
        suggestions=suggestions
    )

# --- ROTA DO SERVICE WORKER ---
BASE_DIR = Path(__file__).resolve().parent


@app.get("/sw.js", include_in_schema=False)
async def service_worker():
    return FileResponse(
        BASE_DIR / "sw.js",
        media_type="application/javascript",
        headers={
            "Cache-Control": "no-cache"
        },
    )

# --- FALLBACK DA SPA ---
@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    index_file = static_path / "index.html"
    if index_file.exists(): return FileResponse(str(index_file))
    return JSONResponse({"detail": "index.html não encontrado"}, status_code=404)

# --- ENDPOINTS DE EXECUÇÃO DE EXTRAÇÃO (FASE 7)
@app.post("/api/extractions", response_model=ExtractionResult)
async def record_extraction(ext_in: ExtractionCreate, authorization: Annotated[str | None, Depends(get_token_from_header)] = None, db: Session = Depends(get_db)):
    u = await get_current_user(db, token=authorization)
    payload = ext_in.model_dump(exclude={"operation_id"})
    user_id = u.id
    key = str(ext_in.operation_id) if ext_in.operation_id else None
    fingerprint = hashlib.sha256(ext_in.model_dump_json().encode()).hexdigest()

    def result(extraction, dose):
        extraction.stock_deducted = dose
        return extraction

    def replay(receipt):
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, "Este preparo já foi registrado com outros dados.")
        return result(db.get(Extraction, receipt.extraction_id), receipt.deducted)

    if key:
        receipt = db.get(ExtractionReceipt, (user_id, key))
        if receipt:
            return replay(receipt)

    rec = None

    if ext_in.recipe_id is not None:
        rec = db.query(Recipe).filter(Recipe.id == ext_in.recipe_id, Recipe.user_id == u.id).first()
        if not rec:
            raise HTTPException(status_code=400, detail="A receita selecionada é inválida.")
        if payload.get("coffee_id") is None and rec.coffee_id is not None:
            payload["coffee_id"] = rec.coffee_id

    if payload.get("coffee_id") is not None:
        coffee = db.query(Coffee).filter(Coffee.id == payload["coffee_id"], Coffee.user_id == u.id).first()
        if not coffee:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    
    coffee_id = payload["coffee_id"]
    dose = rec.coffee_weight if rec and coffee_id is not None else 0.0
    extraction = Extraction(**payload, user_id=user_id)
    try:
        db.add(extraction)
        db.flush()
        if key:
            # Reserve the key before touching inventory, even for concurrent retries.
            db.add(ExtractionReceipt(user_id=user_id, operation_id=key,
                                     fingerprint=fingerprint, extraction_id=extraction.id,
                                     deducted=dose))
            db.flush()
        if dose:
            stock = db.query(Stock).filter_by(coffee_id=coffee_id)
            changed = stock.filter(Stock.current_quantity >= dose).update(
                {Stock.current_quantity: Stock.current_quantity - dose},
                synchronize_session=False,
            )
            if not changed:
                raise HTTPException(409, "Estoque insuficiente ou indisponível. Confira o saldo e tente novamente.")
            db.add(StockMovement(stock_id=stock.one().id, quantity_changed=-dose,
                                 action_type="consumo", notes=f"Preparo da receita: {rec.name}"))
        db.commit()
    except IntegrityError:
        db.rollback()
        receipt = db.get(ExtractionReceipt, (user_id, key)) if key else None
        if receipt:
            return replay(receipt)
        raise
    except Exception:
        db.rollback()
        raise
    return result(extraction, dose)
