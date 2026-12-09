"""project item positions

Revision ID: y6p8r0t2v4x7
Revises: x5o7q9s1u3w6
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "y6p8r0t2v4x7"
down_revision: str | Sequence[str] | None = "x5o7q9s1u3w6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("project_folders", sa.Column("position", sa.Integer(), nullable=True))
    op.add_column("threads", sa.Column("project_position", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("threads", "project_position")
    op.drop_column("project_folders", "position")
