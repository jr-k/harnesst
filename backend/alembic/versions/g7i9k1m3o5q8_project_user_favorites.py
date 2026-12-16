"""project user favorites

Revision ID: g7i9k1m3o5q8
Revises: f6h8j0l2n4p7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "g7i9k1m3o5q8"
down_revision: str | Sequence[str] | None = "f6h8j0l2n4p7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_user_favorites",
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
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "project_id"),
    )
    op.create_index(
        "ix_project_user_favorites_project_id",
        "project_user_favorites",
        ["project_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_project_user_favorites_project_id", table_name="project_user_favorites"
    )
    op.drop_table("project_user_favorites")
