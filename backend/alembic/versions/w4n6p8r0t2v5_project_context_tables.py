"""project context tables

Revision ID: w4n6p8r0t2v5
Revises: v3m5o7q9s1u4
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "w4n6p8r0t2v5"
down_revision: str | Sequence[str] | None = "v3m5o7q9s1u4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "project_context_files",
        sa.Column(
            "table_data",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
    )


def downgrade() -> None:
    op.execute("DELETE FROM project_context_files WHERE kind = 'table'")
    op.drop_column("project_context_files", "table_data")
