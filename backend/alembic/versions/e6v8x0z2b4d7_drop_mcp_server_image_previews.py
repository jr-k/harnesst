"""drop per-server image preview settings

Revision ID: e6v8x0z2b4d7
Revises: d5u7w9y1a3c6
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "e6v8x0z2b4d7"
down_revision: str | Sequence[str] | None = "d5u7w9y1a3c6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("mcp_server_image_previews")


def downgrade() -> None:
    op.create_table(
        "mcp_server_image_previews",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "mcp_server_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("mcp_servers.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("url_template", sa.String(length=2048), nullable=False),
        sa.Column("header_name", sa.String(length=255), nullable=True),
        sa.Column("header_value_encrypted", sa.Text(), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
