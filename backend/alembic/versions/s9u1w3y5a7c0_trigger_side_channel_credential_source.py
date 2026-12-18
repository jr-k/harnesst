"""trigger and side-channel credential source

Revision ID: s9u1w3y5a7c0
Revises: r8t0v2x4z6b9
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "s9u1w3y5a7c0"
down_revision: str | Sequence[str] | None = "r8t0v2x4z6b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "triggers",
        sa.Column("credential_source", sa.String(length=16), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "side_channel_credential_source", sa.String(length=16), nullable=True
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "side_channel_credential_source")
    op.drop_column("triggers", "credential_source")
