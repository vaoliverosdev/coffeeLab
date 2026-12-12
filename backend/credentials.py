import re
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from jose import jwt

from backend.config import get_settings

ALGORITHM = "HS256"


def hash_password(p: str) -> str:
    return bcrypt.hashpw(p.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(p: str, h: str) -> bool:
    raw = p.encode("utf-8")
    return len(raw) <= 72 and bcrypt.checkpw(raw, h.encode("utf-8"))


def create_access_token(data: dict, d: Optional[timedelta] = None) -> str:
    encode = data.copy()
    encode.update({"exp": int((datetime.now(timezone.utc) + (d or timedelta(days=7))).timestamp())})
    return jwt.encode(encode, get_settings().secret_key, algorithm=ALGORITHM)


COMMON_PASSWORDS = {
    "12345",
    "123456",
    "12345678",
    "123456789",
    "password",
    "senha123",
    "abcde",
    "abcdef",
}


def validate_password_strength(password: str, email: str | None = None) -> str:
    if len(password.encode("utf-8")) > 72:
        raise ValueError("A senha deve ter até 72 bytes em UTF-8.")
    if len(password) < 8:
        raise ValueError("A senha precisa ter pelo menos 8 caracteres.")
    if password.lower() in COMMON_PASSWORDS:
        raise ValueError("Escolha uma senha menos óbvia.")
    if email and email.split("@")[0].lower() in password.lower():
        raise ValueError("A senha não deve conter partes do seu e-mail.")
    if not re.search(r"[A-Z]", password):
        raise ValueError("A senha precisa ter pelo menos uma letra maiúscula.")
    if not re.search(r"[a-z]", password):
        raise ValueError("A senha precisa ter pelo menos uma letra minúscula.")
    if not re.search(r"\d", password):
        raise ValueError("A senha precisa ter pelo menos um número.")
    return password
