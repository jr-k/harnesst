"""project user positions

Revision ID: a1c3e5g7i9k2
Revises: z7q9s1u3w5y8
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "a1c3e5g7i9k2"
down_revision: str | Sequence[str] | None = "z7q9s1u3w5y8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_user_positions",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "project_id"),
    )
    op.create_index(
        op.f("ix_project_user_positions_project_id"),
        "project_user_positions",
        ["project_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_project_user_positions_project_id"),
        table_name="project_user_positions",
    )
    op.drop_table("project_user_positions")
