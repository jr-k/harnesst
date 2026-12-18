"""codebase user favorites

Revision ID: l2n4p6r8t0v3
Revises: k1m3o5q7s9u2
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "l2n4p6r8t0v3"
down_revision: str | Sequence[str] | None = "k1m3o5q7s9u2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "codebase_user_favorites",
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
        sa.Column("codebase_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["codebase_id"], ["codebases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "codebase_id"),
    )
    op.create_index(
        "ix_codebase_user_favorites_codebase_id",
        "codebase_user_favorites",
        ["codebase_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_codebase_user_favorites_codebase_id",
        table_name="codebase_user_favorites",
    )
    op.drop_table("codebase_user_favorites")
