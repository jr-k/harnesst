"""user model access

Revision ID: r8t0v2x4z6b9
Revises: q7s9u1w3y5a8
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "r8t0v2x4z6b9"
down_revision: str | Sequence[str] | None = "q7s9u1w3y5a8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("model_access", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "model_access")
