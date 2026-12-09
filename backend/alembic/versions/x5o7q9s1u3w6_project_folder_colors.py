"""project folder colors

Revision ID: x5o7q9s1u3w6
Revises: w4n6p8r0t2v5
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "x5o7q9s1u3w6"
down_revision: str | Sequence[str] | None = "w4n6p8r0t2v5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "project_folders", sa.Column("color", sa.String(length=7), nullable=True)
    )
    op.add_column(
        "project_context_folders",
        sa.Column("color", sa.String(length=7), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("project_context_folders", "color")
    op.drop_column("project_folders", "color")
