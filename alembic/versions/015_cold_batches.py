"""Cold infusions keep their own immutable plan until filtration."""
import sqlalchemy as sa
from alembic import op

revision = "015"
down_revision = "014"


def upgrade():
    if sa.inspect(op.get_bind()).has_table("cold_batches"):
        return
    op.create_table(
        "cold_batches",
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("key", sa.String(36), primary_key=True),
        sa.Column("coffee_id", sa.Integer, nullable=False),
        sa.Column("recipe_id", sa.Integer, nullable=False),
        sa.Column("started_at", sa.DateTime, nullable=False),
        sa.Column("due_at", sa.DateTime, nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("notified", sa.Boolean, nullable=False),
        sa.Column("plan", sa.JSON, nullable=False),
        sa.Column("movement_id", sa.Integer),
        sa.Column("extraction_id", sa.Integer),
        sa.Column("result", sa.JSON),
    )
    op.create_index("ix_cold_due", "cold_batches", ["status", "due_at"])


def downgrade():
    op.drop_table("cold_batches")
