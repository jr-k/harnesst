"""user new conversation agent

Revision ID: l3c5e7g9i1k4
Revises: k2b4d6f8h0j3
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "l3c5e7g9i1k4"
down_revision: str | Sequence[str] | None = "k2b4d6f8h0j3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "new_conversation_agent",
            sa.String(length=16),
            nullable=False,
            server_default="default",
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "new_conversation_agent")
