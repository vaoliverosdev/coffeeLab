"""Deduplicate guided extractions by user and operation."""
from alembic import op
import sqlalchemy as sa

revision = "003"
down_revision = "002"
branch_labels = None
depends_on = None


def upgrade():
    # Existing installations may already have started with create_all.
    if sa.inspect(op.get_bind()).has_table("extraction_receipts"):
        return
    op.create_table(
        "extraction_receipts",
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("operation_id", sa.String(36), primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("extraction_id", sa.Integer, sa.ForeignKey("extractions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("deducted", sa.Float, nullable=False),
    )


def downgrade():
    op.drop_table("extraction_receipts")
