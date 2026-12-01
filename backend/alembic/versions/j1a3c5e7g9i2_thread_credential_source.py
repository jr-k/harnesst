"""thread credential source

Revision ID: j1a3c5e7g9i2
Revises: i0z2b4d6f8h1
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "j1a3c5e7g9i2"
down_revision: str | Sequence[str] | None = "i0z2b4d6f8h1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "threads",
        sa.Column("credential_source", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("threads", "credential_source")
