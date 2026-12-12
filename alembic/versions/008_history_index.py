"""Index the timeline and daily count per user."""

from alembic import op

revision = "008"
down_revision = "007"
branch_labels = None
depends_on = None


def upgrade():
    op.create_index(
        "ix_extractions_user_date_id",
        "extractions",
        ["user_id", "extraction_date", "id"],
        if_not_exists=True,
    )


def downgrade():
    op.drop_index("ix_extractions_user_date_id", table_name="extractions", if_exists=True)
