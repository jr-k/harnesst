"""llm usage credential source

Revision ID: x4z6b8d0f2h5
Revises: w3y5a7c9e1g4
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "x4z6b8d0f2h5"
down_revision: str | Sequence[str] | None = "w3y5a7c9e1g4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "llm_usage",
        sa.Column("credential_source", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("llm_usage", "credential_source")
