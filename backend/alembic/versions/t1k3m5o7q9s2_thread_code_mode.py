"""thread code mode

Revision ID: t1k3m5o7q9s2
Revises: s0j2l4n6p8r1
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "t1k3m5o7q9s2"
down_revision: str | Sequence[str] | None = "s0j2l4n6p8r1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "threads",
        sa.Column(
            "code_mode_enabled", sa.Boolean(), server_default="true", nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_column("threads", "code_mode_enabled")
