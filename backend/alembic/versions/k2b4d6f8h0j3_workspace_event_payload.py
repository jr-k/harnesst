"""workspace event payload

Revision ID: k2b4d6f8h0j3
Revises: j1a3c5e7g9i2
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "k2b4d6f8h0j3"
down_revision: str | Sequence[str] | None = "j1a3c5e7g9i2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "workspace_event_outbox",
        sa.Column("payload", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("workspace_event_outbox", "payload")
