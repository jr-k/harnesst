"""user auto approve computer sudo

Revision ID: o6f8h0j2l4n7
Revises: n5e7g9i1k3m6
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "o6f8h0j2l4n7"
down_revision: str | Sequence[str] | None = "n5e7g9i1k3m6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "auto_approve_computer_sudo",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "auto_approve_computer_sudo")
