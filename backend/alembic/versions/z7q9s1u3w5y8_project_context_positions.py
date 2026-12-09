"""project context positions

Revision ID: z7q9s1u3w5y8
Revises: y6p8r0t2v4x7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "z7q9s1u3w5y8"
down_revision: str | Sequence[str] | None = "y6p8r0t2v4x7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "project_context_files", sa.Column("position", sa.Integer(), nullable=True)
    )
    op.add_column(
        "project_context_folders", sa.Column("position", sa.Integer(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("project_context_folders", "position")
    op.drop_column("project_context_files", "position")
