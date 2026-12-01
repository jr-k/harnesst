"""workspace membership thread tabs

Revision ID: i0z2b4d6f8h1
Revises: h9y1a3c5e7g0
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "i0z2b4d6f8h1"
down_revision: str | Sequence[str] | None = "h9y1a3c5e7g0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workspace_memberships",
        sa.Column(
            "thread_tabs",
            postgresql.JSONB(),
            server_default=sa.text("'[]'"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("workspace_memberships", "thread_tabs")
