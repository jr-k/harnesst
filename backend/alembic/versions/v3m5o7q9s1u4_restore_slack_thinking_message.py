"""restore slack thinking message

Revision ID: v3m5o7q9s1u4
Revises: u2l4n6p8r0t3
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "v3m5o7q9s1u4"
down_revision: str | Sequence[str] | None = "u2l4n6p8r0t3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agent_slack_bots",
        sa.Column(
            "show_thinking_message",
            sa.Boolean(),
            server_default="true",
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("agent_slack_bots", "show_thinking_message")
