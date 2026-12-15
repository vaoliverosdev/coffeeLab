"""Immutable recipe parameters and water measurements per extraction."""
import sqlalchemy as sa
from alembic import op

revision = "014"
down_revision = "013"


def upgrade():
    if sa.inspect(op.get_bind()).has_table("brew_snapshots"):
        return
    op.create_table(
        "brew_snapshots",
        sa.Column("extraction_id", sa.Integer, sa.ForeignKey("extractions.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("recipe_data", sa.JSON),
        sa.Column("recipe_name", sa.String(120)),
        sa.Column("method", sa.String(100)),
        sa.Column("dose", sa.Float),
        sa.Column("planned_water", sa.Float),
        sa.Column("actual_water", sa.Float),
    )


def downgrade():
    op.drop_table("brew_snapshots")
