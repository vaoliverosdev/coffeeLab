"""Shared authentication limits and AI usage accounting."""
from alembic import op
import sqlalchemy as sa

revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("auth_windows"):
        op.create_table("auth_windows",
                        sa.Column("key", sa.String(64), primary_key=True),
                        sa.Column("attempts", sa.Integer(), nullable=False),
                        sa.Column("expires", sa.DateTime(), nullable=False))
        op.create_index("ix_auth_windows_expires", "auth_windows", ["expires"])
    if not inspector.has_table("ai_usage"):
        op.create_table("ai_usage",
                        sa.Column("id", sa.Integer(), primary_key=True),
                        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
                        sa.Column("started", sa.DateTime(), nullable=False),
                        sa.Column("status", sa.String(16), nullable=False),
                        sa.Column("tokens", sa.Integer()),
                        sa.Column("credits", sa.Numeric(24, 12)))
        op.create_index("ix_ai_user_time", "ai_usage", ["user_id", "started"])


def downgrade():
    op.drop_table("ai_usage")
    op.drop_table("auth_windows")
