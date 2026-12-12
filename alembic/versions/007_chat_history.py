"""Include the existing chat history in fresh Alembic installations."""
from alembic import op
import sqlalchemy as sa

revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("ai_chat_sessions"):
        op.create_table(
            "ai_chat_sessions",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(255), nullable=False),
            sa.Column("created_at", sa.DateTime),
        )
        op.create_index("ix_ai_chat_sessions_id", "ai_chat_sessions", ["id"])
    if not inspector.has_table("ai_chat_messages"):
        op.create_table(
            "ai_chat_messages",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("session_id", sa.Integer, sa.ForeignKey("ai_chat_sessions.id", ondelete="CASCADE"), nullable=False),
            sa.Column("role", sa.String(50), nullable=False),
            sa.Column("content", sa.Text, nullable=False),
            sa.Column("created_at", sa.DateTime),
        )
        op.create_index("ix_ai_chat_messages_id", "ai_chat_messages", ["id"])


def downgrade():
    # Version 006 already uses both tables. Preserve existing conversations.
    pass
