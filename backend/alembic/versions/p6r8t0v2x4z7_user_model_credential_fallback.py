"""user model credential fallback

Revision ID: p6r8t0v2x4z7
Revises: o5q7s9u1w3y6
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "p6r8t0v2x4z7"
down_revision: str | Sequence[str] | None = "o5q7s9u1w3y6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "model_credential_fallback",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "model_credential_fallback")
