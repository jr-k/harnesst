"""per-server OAuth redirect URI override

Revision ID: f7w9y1a3c5e8
Revises: e6v8x0z2b4d7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "f7w9y1a3c5e8"
down_revision: str | Sequence[str] | None = "e6v8x0z2b4d7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "mcp_servers",
        sa.Column("oauth_redirect_uri", sa.String(length=2048), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("mcp_servers", "oauth_redirect_uri")
