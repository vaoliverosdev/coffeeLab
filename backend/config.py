from datetime import datetime, timezone
import re
from decimal import Decimal
from functools import lru_cache
from typing import Optional

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_SECRET_KEY = "change-me-to-something-really-truly-secret"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    database_url: str = "sqlite:///./coffee_lab_dev.db"
    secret_key: str = DEFAULT_SECRET_KEY
    openrouter_api_key: Optional[str] = None
    ai_daily_limit: int = Field(20, ge=1, le=10000)
    ai_minute_limit: int = Field(4, ge=1, le=1000)
    ai_daily_credit_limit: Optional[Decimal] = Field(None, gt=0, allow_inf_nan=False)
    app_env: str = "development"
    nf_hosts: str = ""
    public_base_url: str = "http://localhost:8000"
    allowed_origins: str = "*"
    google_client_id: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: int = 587
    smtp_username: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_from_email: Optional[str] = None
    smtp_from_name: str = "Coffee Lab"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    # Trust only the provider-supplied runtime variable, never inbound Host headers.
    if settings.nf_hosts and settings.app_env.lower() == "production":
        if "public_base_url" not in settings.model_fields_set:
            hosts = [name.strip().lower() for name in settings.nf_hosts.split(",")
                     if re.fullmatch(r"[a-z0-9-]+\.code\.run", name.strip().lower())]
            if len(hosts) != 1:
                raise RuntimeError("Defina PUBLIC_BASE_URL para o domínio HTTPS do Coffee Lab.")
            settings.public_base_url = "https://" + hosts[0]
        if "allowed_origins" not in settings.model_fields_set:
            settings.allowed_origins = settings.public_base_url.rstrip("/")
    return settings


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def validate_runtime_settings() -> None:
    settings = get_settings()
    if settings.app_env.lower() != "production":
        return

    errors = []
    if (
        not settings.secret_key
        or settings.secret_key == DEFAULT_SECRET_KEY
        or len(settings.secret_key) < 32
    ):
        errors.append("configure uma SECRET_KEY forte com pelo menos 32 caracteres")
    if settings.allowed_origins.strip() in {"", "*"}:
        errors.append("restrinja ALLOWED_ORIGINS ao domínio público do app")
    if settings.public_base_url.startswith(("http://localhost", "http://127.0.0.1")):
        errors.append("configure PUBLIC_BASE_URL com a URL pública de produção")
    if settings.database_url.startswith("sqlite"):
        errors.append("configure DATABASE_URL com PostgreSQL/NeonDB em produção")

    if errors:
        raise RuntimeError("Configuração insegura para produção: " + "; ".join(errors) + ".")
