import secrets
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from backend.config import get_settings, utc_now
from backend.credentials import hash_password, verify_password
from backend.database import get_db
from backend.mail import app_url, send_password_reset_email, send_verification_email
from backend.models import User, PushDevice, DeviceSession
from backend.schemas import (
    AuthActionResponse,
    EmailVerificationRequest,
    GoogleLoginRequest,
    PasswordChanged,
    PasswordChangeRequest,
    PasswordRecoveryRequest,
    PasswordResetRequest,
    ProfileUpdate,
    Token,
    UserCreate,
    UserLogin,
    UserResponse,
)
from backend.security import (
    create_secure_token,
    get_current_user,
    get_token_from_header,
    hash_token,
    issue_session,
    verify_google_credential,
)
from usage_limits import check_auth_rate_limit

router = APIRouter()


@router.get("/api/auth/config")
def auth_config():
    google_client_id = get_settings().google_client_id
    return {
        "google_client_id": google_client_id,
        "google_enabled": bool(google_client_id),
        "google_status_message": "Login com Google ativo."
        if google_client_id
        else "Login com Google indisponível neste ambiente. Configure GOOGLE_CLIENT_ID para ativar.",
    }


@router.post("/api/auth/register", response_model=AuthActionResponse)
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


@router.post("/api/auth/login", response_model=Token)
def login(credentials: UserLogin, request: Request, response: Response, db: Session = Depends(get_db)):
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
    return {
        "access_token": issue_session(db, u, request, response),
        "token_type": "bearer",
        "user": u,
    }


@router.post("/api/auth/resend-verification", response_model=AuthActionResponse)
def resend_verification(
    req: PasswordRecoveryRequest, request: Request, db: Session = Depends(get_db)
):
    check_auth_rate_limit(
        db, request, "resend-verification", account=req.email, limit=5, minutes=20
    )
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


@router.post("/api/auth/verify-email", response_model=AuthActionResponse)
def verify_email(req: EmailVerificationRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "verify-email", limit=12)
    token_hash = hash_token(req.token)
    user = db.query(User).filter(User.email_verification_token_hash == token_hash).first()
    if not user:
        raise HTTPException(status_code=400, detail="Link de verificação inválido.")
    if user.email_verification_expires_at and user.email_verification_expires_at < utc_now():
        raise HTTPException(
            status_code=400, detail="Link de verificação expirado. Solicite um novo."
        )

    user.email_verified = True
    user.email_verification_token_hash = None
    user.email_verification_expires_at = None
    db.commit()
    return {"detail": "E-mail verificado com sucesso. Agora você já pode entrar."}


@router.post("/api/auth/recover", response_model=AuthActionResponse)
def recover_password(req: PasswordRecoveryRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "recover", account=req.email, limit=5, minutes=20)
    user = db.query(User).filter(User.email == req.email.lower()).first()
    response = {
        "detail": "Se este e-mail estiver cadastrado, as instruções de recuperação serão enviadas."
    }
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


@router.post("/api/auth/reset-password", response_model=AuthActionResponse)
def reset_password(req: PasswordResetRequest, request: Request, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "reset-password", limit=8, minutes=20)
    token_hash = hash_token(req.token)
    valid = db.query(User).filter(
        User.password_reset_token_hash == token_hash,
        User.password_reset_expires_at > utc_now(),
        User.is_active.is_(True),
    )
    account = valid.first()
    if not account:
        raise HTTPException(400, "Link inválido ou expirado. Solicite um novo.")
    # Consume the link and revoke existing sessions in the same conditional write.
    changed = valid.update(
        {
            User.hashed_password: hash_password(req.password),
            User.password_login_enabled: True,
            User.email_verified: True,
            User.password_reset_token_hash: None,
            User.password_reset_expires_at: None,
            User.session_version: User.session_version + 1,
        },
        synchronize_session=False,
    )
    if changed != 1:
        raise HTTPException(400, "Link inválido ou expirado. Solicite um novo.")
    db.query(PushDevice).filter_by(owner=account.id).delete()
    db.query(DeviceSession).filter_by(user_id=account.id).delete()
    db.commit()
    return {"detail": "Senha atualizada. Todas as sessões foram encerradas. Entre novamente."}


@router.post("/api/auth/google", response_model=Token)
async def google_login(req: GoogleLoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    check_auth_rate_limit(db, request, "google-login", limit=12, minutes=15)
    profile = await verify_google_credential(req.credential)
    email = profile["email"]
    google_sub = profile["google_sub"]

    user_by_google = db.query(User).filter(User.google_sub == google_sub).first()
    user_by_email = db.query(User).filter(User.email == email).first()
    if user_by_google and user_by_email and user_by_google.id != user_by_email.id:
        raise HTTPException(
            status_code=409, detail="Esta conta Google já está vinculada a outro usuário."
        )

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
            raise HTTPException(
                status_code=409, detail="Este e-mail já está conectado a outra conta Google."
            )
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Conta indisponível.")
        user.email_verified = True
        user.google_sub = google_sub
        if profile["avatar_url"] and not user.avatar_url:
            user.avatar_url = profile["avatar_url"]
    db.commit()
    db.refresh(user)
    return {
        "access_token": issue_session(db, user, request, response),
        "token_type": "bearer",
        "user": user,
    }


@router.get("/api/auth/me", response_model=UserResponse)
async def get_me(
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    return await get_current_user(db, token=authorization)


@router.put("/api/auth/me", response_model=UserResponse)
async def update_profile(
    profile_data: ProfileUpdate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    if profile_data.name:
        u.name = profile_data.name
    if profile_data.bio is not None:
        u.bio = profile_data.bio
    db.commit()
    db.refresh(u)
    return u


@router.put("/api/auth/me/password", response_model=PasswordChanged)
async def change_password(
    req: PasswordChangeRequest,
    request: Request,
    response: Response,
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
        raise HTTPException(
            status_code=400, detail="A nova senha precisa ser diferente da senha atual."
        )

    version = u.session_version + 1
    changed = (
        db.query(User)
        .filter_by(id=u.id, session_version=u.session_version, is_active=True)
        .update(
            {
                User.hashed_password: hash_password(req.new_password),
                User.password_login_enabled: True,
                User.password_reset_token_hash: None,
                User.password_reset_expires_at: None,
                User.session_version: version,
            },
            synchronize_session=False,
        )
    )
    if changed != 1:
        raise HTTPException(401, "Sessão encerrada. Entre novamente.")
    db.query(PushDevice).filter_by(owner=u.id).delete()
    db.query(DeviceSession).filter_by(user_id=u.id).delete()
    db.refresh(u)
    return {
        "detail": "Senha atualizada. Os outros dispositivos foram desconectados.",
        "access_token": issue_session(db, u, request, response),
    }


@router.post("/api/auth/logout-all", response_model=AuthActionResponse)
async def logout_all(
    request: Request,
    response: Response,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    user = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "logout-all", account=user.id)
    user = await get_current_user(db, token=authorization)
    changed = (
        db.query(User)
        .filter_by(id=user.id, session_version=user.session_version)
        .update({User.session_version: User.session_version + 1}, synchronize_session=False)
    )
    if not changed:
        raise HTTPException(401, "Sessão encerrada.")
    db.query(PushDevice).filter_by(owner=user.id).delete()
    db.query(DeviceSession).filter_by(user_id=user.id).delete()
    db.commit()
    if request.cookies.get("cl_session") == authorization:
        response.delete_cookie("cl_session", path="/api")
    return {"detail": "Todas as sessões foram encerradas."}


@router.post("/api/auth/me/google", response_model=UserResponse)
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
        raise HTTPException(
            status_code=409,
            detail="Use uma conta Google com o mesmo e-mail da sua conta Coffee Lab.",
        )

    linked_user = db.query(User).filter(User.google_sub == profile["google_sub"]).first()
    if linked_user and linked_user.id != u.id:
        raise HTTPException(
            status_code=409, detail="Esta conta Google já está vinculada a outro usuário."
        )
    if u.google_sub and u.google_sub != profile["google_sub"]:
        raise HTTPException(
            status_code=409, detail="Sua conta já está conectada a outro login Google."
        )

    u.google_sub = profile["google_sub"]
    u.email_verified = True
    if profile["avatar_url"] and not u.avatar_url:
        u.avatar_url = profile["avatar_url"]
    db.commit()
    db.refresh(u)
    return u


@router.delete("/api/auth/me/google", response_model=UserResponse)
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
        raise HTTPException(
            status_code=400, detail="Defina uma senha antes de desconectar o Google."
        )

    u.google_sub = None
    db.commit()
    db.refresh(u)
    return u
