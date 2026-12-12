"""Store private avatars and coffee photos outside the application filesystem."""
from alembic import op
import sqlalchemy as sa

revision = "004"
down_revision = "003"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("stored_images"):
        return
    op.create_table(
        "stored_images",
        sa.Column("key", sa.String(32), primary_key=True),
        sa.Column("avatar_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), unique=True),
        sa.Column("coffee_id", sa.Integer, sa.ForeignKey("cafes.id", ondelete="CASCADE"), unique=True),
        sa.Column("content", sa.LargeBinary, nullable=False),
        sa.CheckConstraint("(avatar_id IS NULL) <> (coffee_id IS NULL)", name="one_image_target"),
    )


def downgrade():
    op.drop_table("stored_images")
