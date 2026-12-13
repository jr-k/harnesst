"""user language

Revision ID: b2d4f6h8j0l3
Revises: a1c3e5g7i9k2
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "b2d4f6h8j0l3"
down_revision: str | Sequence[str] | None = "a1c3e5g7i9k2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("language", sa.String(length=8), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "language")
