"""agent code mode

Revision ID: q8h0j2l4n6p9
Revises: p7g9i1k3m5o8
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "q8h0j2l4n6p9"
down_revision: str | Sequence[str] | None = "p7g9i1k3m5o8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agents",
        sa.Column(
            "code_mode_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("agents", "code_mode_enabled")
