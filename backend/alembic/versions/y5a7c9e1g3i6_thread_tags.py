"""thread tags

Revision ID: y5a7c9e1g3i6
Revises: x4z6b8d0f2h5
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "y5a7c9e1g3i6"
down_revision: str | Sequence[str] | None = "x4z6b8d0f2h5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "thread_tags",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("color", sa.String(length=7), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_thread_tags_user_id", "thread_tags", ["user_id"])
    op.create_index(
        "uq_thread_tags_owner_name",
        "thread_tags",
        ["workspace_id", "user_id", sa.text("lower(name)")],
        unique=True,
    )
    op.add_column("threads", sa.Column("tag_id", sa.Uuid(), nullable=True))
    op.create_index("ix_threads_tag_id", "threads", ["tag_id"])
    op.create_foreign_key(
        "threads_tag_id_fkey",
        "threads",
        "thread_tags",
        ["tag_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("threads_tag_id_fkey", "threads", type_="foreignkey")
    op.drop_index("ix_threads_tag_id", table_name="threads")
    op.drop_column("threads", "tag_id")
    op.drop_table("thread_tags")
