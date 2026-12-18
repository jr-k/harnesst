"""mcp server accounts

Revision ID: o5q7s9u1w3y6
Revises: n4p6r8t0v2x5
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "o5q7s9u1w3y6"
down_revision: str | Sequence[str] | None = "n4p6r8t0v2x5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "mcp_server_accounts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("mcp_server_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("label", sa.String(length=40), nullable=False),
        sa.ForeignKeyConstraint(
            ["mcp_server_id"], ["mcp_servers.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "mcp_server_id", "user_id", "label", name="uq_mcp_server_account_label"
        ),
    )
    op.create_index(
        "ix_mcp_server_accounts_mcp_server_id",
        "mcp_server_accounts",
        ["mcp_server_id"],
    )
    op.create_index(
        "ix_mcp_server_accounts_user_id", "mcp_server_accounts", ["user_id"]
    )
    op.add_column(
        "threads",
        sa.Column(
            "disabled_mcp_account_ids",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            server_default=sa.text("'[]'"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("threads", "disabled_mcp_account_ids")
    op.drop_index("ix_mcp_server_accounts_user_id", table_name="mcp_server_accounts")
    op.drop_index(
        "ix_mcp_server_accounts_mcp_server_id", table_name="mcp_server_accounts"
    )
    op.drop_table("mcp_server_accounts")
