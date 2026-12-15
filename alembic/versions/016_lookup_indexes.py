"""Cover account-scoped history, tasting and inventory lookups."""
from alembic import op
import sqlalchemy as sa

revision = "016"
down_revision = "015"

INDEXES = {
    "cafes": [
        "user_id",
        "name",
        "id"
    ],
    "stock_movements": [
        "stock_id",
        "created_at",
        "id"
    ],
    "sensory_logs": [
        "user_id",
        "extraction_id",
        "coffee_id",
        "created_at",
        "id"
    ],
    "extraction_receipts": [
        "user_id",
        "extraction_id"
    ]
}


def upgrade():
    inspector = sa.inspect(op.get_bind())
    for table, columns in INDEXES.items():
        name = f"ix_{table}_lookup"
        if not any(index["name"] == name for index in inspector.get_indexes(table)):
            op.create_index(name, table, columns)


def downgrade():
    for table in reversed(INDEXES):
        op.drop_index(f"ix_{table}_lookup", table_name=table)
