from sqlalchemy import inspect, text

from backend.config import get_settings
from backend.database import engine


def get_allowed_origins() -> list[str]:
    value = get_settings().allowed_origins.strip()
    if not value or value == "*":
        return ["*"]
    return [origin.strip() for origin in value.split(",") if origin.strip()]


def ensure_history_index() -> None:
    # Existing installations may start directly with uvicorn without running Alembic.
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_extractions_user_date_id "
                "ON extractions (user_id, extraction_date, id)"
            )
        )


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
            conn.execute(
                text("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_google_sub ON users (google_sub)")
            )
            conn.execute(
                text(
                    "UPDATE users SET email_verified = 1 "
                    "WHERE email_verified = 0 AND email_verification_token_hash IS NULL"
                )
            )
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
        conn.execute(
            text(
                "UPDATE users SET email_verified = TRUE "
                "WHERE email_verified = FALSE AND email_verification_token_hash IS NULL"
            )
        )
