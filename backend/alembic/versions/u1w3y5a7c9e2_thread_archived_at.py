"""thread archived_at

Revision ID: u1w3y5a7c9e2
Revises: t0v2x4z6b8d1
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "u1w3y5a7c9e2"
down_revision: str | Sequence[str] | None = "t0v2x4z6b8d1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "threads",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("threads", "archived_at")
