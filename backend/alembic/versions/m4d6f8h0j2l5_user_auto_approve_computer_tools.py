"""user auto approve computer tools

Revision ID: m4d6f8h0j2l5
Revises: l3c5e7g9i1k4
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "m4d6f8h0j2l5"
down_revision: str | Sequence[str] | None = "l3c5e7g9i1k4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "auto_approve_computer_tools",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "auto_approve_computer_tools")
