from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect, text

from backend.config import get_settings
from backend.database import Base, engine


def get_allowed_origins() -> list[str]:
    value = get_settings().allowed_origins.strip()
    if not value or value == "*":
        return ["*"]
    return [origin.strip() for origin in value.split(",") if origin.strip()]


def migrate():
    """Run the same Alembic chain on direct uvicorn starts and managed deploys."""
    root = Path(__file__).resolve().parents[1]
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "alembic"))
    with engine.begin() as connection:
        if connection.dialect.name == "postgresql":
            connection.execute(text("SELECT pg_advisory_xact_lock(7301844)"))
        config.attributes["connection"] = connection
        revision = MigrationContext.configure(connection).get_current_revision()
        inspector = inspect(connection)
        if not revision and inspector.has_table("users"):
            # v18.43 deployments created their schema without a revision.
            # Never infer a baseline from partial installations.
            tables = set(inspector.get_table_names())
            required = set(Base.metadata.tables) - {"device_sessions"}
            if not required <= tables:
                raise RuntimeError("Incomplete legacy database. Review tables before migration.")
            columns = inspector.get_multi_columns(filter_names=list(required))
            for name in required:
                table = Base.metadata.tables[name]
                existing = {c["name"] for c in columns[(None, table.name)]}
                if not set(table.columns.keys()) <= existing:
                    raise RuntimeError(f"Review legacy columns in {table.name} before migration.")
            command.stamp(config, "015")
        command.upgrade(config, "head")
