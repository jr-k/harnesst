"""agent browser mode

Revision ID: s0j2l4n6p8r1
Revises: r9i1k3m5o7q0
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "s0j2l4n6p8r1"
down_revision: str | Sequence[str] | None = "r9i1k3m5o7q0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agents",
        sa.Column(
            "browser_enabled", sa.Boolean(), server_default="false", nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_column("agents", "browser_enabled")
