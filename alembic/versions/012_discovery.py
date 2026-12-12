"""Community inbox and opt-in browser subscriptions."""

import sqlalchemy as sa

from alembic import op

revision = "012"
down_revision = "011"


def upgrade():
    for name, fields in [
        (
            "community_alerts",
            [
                sa.Column("id", sa.Integer, primary_key=True),
                sa.Column(
                    "actor",
                    sa.Integer,
                    sa.ForeignKey("users.id", ondelete="CASCADE"),
                    nullable=False,
                ),
                sa.Column("kind", sa.String(10), nullable=False),
                sa.Column(
                    "entry", sa.Integer, sa.ForeignKey("community_entries.id", ondelete="CASCADE")
                ),
                sa.Column("created_at", sa.DateTime, nullable=False),
            ],
        ),
        (
            "push_devices",
            [
                sa.Column("key", sa.String(64), primary_key=True),
                sa.Column("endpoint", sa.Text, nullable=False),
                sa.Column("followers", sa.Boolean, nullable=False),
                sa.Column("interactions", sa.Boolean, nullable=False),
                sa.Column("last_sent", sa.DateTime),
            ],
        ),
    ]:
        if not sa.inspect(op.get_bind()).has_table(name):
            op.create_table(
                name,
                *fields,
                sa.Column(
                    "owner",
                    sa.Integer,
                    sa.ForeignKey("users.id", ondelete="CASCADE"),
                    nullable=False,
                ),
            )
            op.create_index("ix_" + name + "_owner", name, ["owner"])


def downgrade():
    op.drop_table("push_devices")
    op.drop_table("community_alerts")
