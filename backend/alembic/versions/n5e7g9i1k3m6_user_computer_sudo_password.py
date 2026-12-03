"""user computer sudo password

Revision ID: n5e7g9i1k3m6
Revises: m4d6f8h0j2l5
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "n5e7g9i1k3m6"
down_revision: str | Sequence[str] | None = "m4d6f8h0j2l5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("computer_sudo_password_encrypted", sa.String(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "computer_sudo_password_encrypted")
