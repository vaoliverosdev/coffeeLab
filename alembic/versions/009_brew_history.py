"""Account-scoped favorites and saved pairs."""

import sqlalchemy as sa
from alembic import op

revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def key(name, table="extractions"):
    return sa.Column(
        name, sa.Integer, sa.ForeignKey(table + ".id", ondelete="CASCADE"), primary_key=True
    )


def upgrade():
    # Deployments that bootstrap with create_all may already have these tables.
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("brew_favorites"):
        op.create_table("brew_favorites", key("user_id", "users"), key("extraction_id"))
    if not inspector.has_table("brew_comparisons"):
        op.create_table(
            "brew_comparisons",
            key("user_id", "users"),
            key("first_id"),
            key("second_id"),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )


def downgrade():
    op.drop_table("brew_comparisons")
    op.drop_table("brew_favorites")
