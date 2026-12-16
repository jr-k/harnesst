"""usage budget blocking and timezone

Revision ID: i9k1m3o5q7s0
Revises: h8j0l2n4p6r9
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "i9k1m3o5q7s0"
down_revision: str | Sequence[str] | None = "h8j0l2n4p6r9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "usage_budgets",
        sa.Column(
            "blocking", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
    )
    op.add_column(
        "usage_budgets",
        sa.Column(
            "timezone", sa.String(length=64), nullable=False, server_default="UTC"
        ),
    )


def downgrade() -> None:
    op.drop_column("usage_budgets", "timezone")
    op.drop_column("usage_budgets", "blocking")
