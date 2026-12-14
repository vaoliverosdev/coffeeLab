"""Audit confirmed stock movements and reserve purchase keys."""
import sqlalchemy as sa
from alembic import op

revision = "013"
down_revision = "012"


def upgrade():
    if sa.inspect(op.get_bind()).has_table("stock_audits"):
        return
    op.create_table(
        "stock_audits",
        sa.Column("movement_id", sa.Integer, sa.ForeignKey("stock_movements.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("purchase_key", sa.String(36)),
        sa.Column("extraction_id", sa.Integer, sa.ForeignKey("extractions.id", ondelete="SET NULL")),
        sa.Column("before_g", sa.Float, nullable=False),
        sa.Column("after_g", sa.Float, nullable=False),
        sa.Column("opened", sa.Boolean, nullable=False),
        sa.UniqueConstraint("user_id", "purchase_key", name="uq_purchase_key"),
    )


def downgrade():
    op.drop_table("stock_audits")
