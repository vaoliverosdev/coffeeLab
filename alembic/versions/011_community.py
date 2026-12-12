"""Community posts, comments, reactions, reports and blocks."""

import sqlalchemy as sa

from alembic import op

revision = "011"
down_revision = "010"
branch_labels = None
depends_on = None


def ref(name, table="users", primary=True, nullable=False):
    return sa.Column(
        name,
        sa.Integer,
        sa.ForeignKey(table + ".id", ondelete="CASCADE"),
        primary_key=primary,
        nullable=nullable,
    )


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("community_entries"):
        op.create_table(
            "community_entries",
            sa.Column("id", sa.Integer, primary_key=True),
            ref("author_id", primary=False),
            ref("parent_id", "community_entries", False, True),
            sa.Column("body", sa.String(800), nullable=False),
            sa.Column("card", sa.JSON),
            sa.Column("photo", sa.LargeBinary),
            sa.Column("hidden", sa.Boolean, nullable=False),
            sa.Column("created_at", sa.DateTime, nullable=False),
        )
        op.create_index("ix_community_thread", "community_entries", ["parent_id", "id"])
        op.create_index("ix_community_author", "community_entries", ["author_id", "created_at"])
    if not inspector.has_table("community_relations"):
        op.create_table(
            "community_relations",
            ref("actor"),
            ref("target"),
            sa.Column("kind", sa.String(10), nullable=False),
        )
        op.create_index("ix_community_relations_lookup", "community_relations", ["target", "kind"])
    if not inspector.has_table("community_marks"):
        op.create_table(
            "community_marks",
            ref("user_id"),
            ref("entry_id", "community_entries"),
            sa.Column("kind", sa.String(10), primary_key=True),
        )
        op.create_index("ix_community_marks_lookup", "community_marks", ["entry_id", "kind"])
    if not inspector.has_table("community_reports"):
        op.create_table(
            "community_reports",
            ref("user_id"),
            ref("entry_id", "community_entries"),
            sa.Column("reason", sa.String(40), nullable=False),
            sa.Column("resolved", sa.Boolean, nullable=False),
            sa.Column("created_at", sa.DateTime, nullable=False),
        )
        op.create_index(
            "ix_community_reports_lookup", "community_reports", ["resolved", "created_at"]
        )


def downgrade():
    for suffix in ["reports", "marks", "relations", "entries"]:
        op.drop_table("community_" + suffix)
