"""user web credential source

Revision ID: v2x4z6b8d0f3
Revises: u1w3y5a7c9e2
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "v2x4z6b8d0f3"
down_revision: str | Sequence[str] | None = "u1w3y5a7c9e2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("web_credential_source", sa.String(length=16), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "web_credential_source")
