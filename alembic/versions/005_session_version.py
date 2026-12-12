"""Version access tokens per account."""
from alembic import op
import sqlalchemy as sa

revision = "005"
down_revision = "004"
branch_labels = None
depends_on = None


def upgrade():
    columns = sa.inspect(op.get_bind()).get_columns("users")
    if not any(c["name"] == "session_version" for c in columns):
        op.add_column("users", sa.Column("session_version", sa.Integer, nullable=False, server_default="0"))


def downgrade():
    op.drop_column("users", "session_version")
