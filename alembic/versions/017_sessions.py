"""Revocable device sessions."""
import sqlalchemy as sa
from alembic import op

revision = "017"
down_revision = "016"


def upgrade():
    if sa.inspect(op.get_bind()).has_table("device_sessions"):
        return
    op.create_table(
        "device_sessions",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("label", sa.String(80), nullable=False),
        sa.Column("push_key", sa.String(64)),
        sa.Column("created", sa.DateTime, nullable=False),
        sa.Column("expires", sa.DateTime, nullable=False),
    )
    for key in ["user_id", "expires"]:
        op.create_index("ix_device_sessions_" + key, "device_sessions", [key])


def downgrade():
    op.drop_table("device_sessions")
