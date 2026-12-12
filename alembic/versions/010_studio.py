"""Private profiles and revocable recipe snapshots."""

import sqlalchemy as sa
from alembic import op

revision = "010"
down_revision = "009"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("barista_profiles"):
        op.create_table(
            "barista_profiles",
            sa.Column(
                "user_id",
                sa.Integer,
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column("handle", sa.String(24), nullable=False, unique=True),
            sa.Column("bio", sa.String(240), nullable=False),
            sa.Column("methods", sa.String(120), nullable=False),
            sa.Column("visible", sa.Boolean, nullable=False),
            sa.Column("cover", sa.LargeBinary),
        )
    if not inspector.has_table("recipe_links"):
        op.create_table(
            "recipe_links",
            sa.Column(
                "recipe_id",
                sa.Integer,
                sa.ForeignKey("recipes.id", ondelete="CASCADE"),
                primary_key=True,
            ),
            sa.Column("code", sa.String(48), nullable=False, unique=True),
            sa.Column("snapshot", sa.JSON, nullable=False),
        )


def downgrade():
    op.drop_table("recipe_links")
    op.drop_table("barista_profiles")
