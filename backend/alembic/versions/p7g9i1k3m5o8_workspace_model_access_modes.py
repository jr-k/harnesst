"""workspace model access modes

Revision ID: p7g9i1k3m5o8
Revises: o6f8h0j2l4n7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "p7g9i1k3m5o8"
down_revision: str | Sequence[str] | None = "o6f8h0j2l4n7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workspaces",
        sa.Column(
            "api_keys_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "workspaces",
        sa.Column(
            "subscriptions_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )


def downgrade() -> None:
    op.drop_column("workspaces", "subscriptions_enabled")
    op.drop_column("workspaces", "api_keys_enabled")
