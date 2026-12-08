"""drop slack thinking message

Revision ID: u2l4n6p8r0t3
Revises: t1k3m5o7q9s2
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "u2l4n6p8r0t3"
down_revision: str | Sequence[str] | None = "t1k3m5o7q9s2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_column("agent_slack_bots", "show_thinking_message")


def downgrade() -> None:
    op.add_column(
        "agent_slack_bots",
        sa.Column(
            "show_thinking_message",
            sa.Boolean(),
            server_default="true",
            nullable=False,
        ),
    )
