"""thread rewind restore

Revision ID: d4f6h8j0l2n5
Revises: c3e5g7i9k1m4
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "d4f6h8j0l2n5"
down_revision: str | Sequence[str] | None = "c3e5g7i9k1m4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "threads",
        sa.Column("rewind_restore_checkpoint_id", sa.String(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("threads", "rewind_restore_checkpoint_id")
