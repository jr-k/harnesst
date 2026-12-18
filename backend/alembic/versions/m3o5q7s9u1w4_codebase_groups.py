"""codebase groups

Revision ID: m3o5q7s9u1w4
Revises: l2n4p6r8t0v3
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "m3o5q7s9u1w4"
down_revision: str | Sequence[str] | None = "l2n4p6r8t0v3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("codebases", sa.Column("group", sa.String(length=255), nullable=True))
    op.create_index("ix_codebases_group", "codebases", ["group"])


def downgrade() -> None:
    op.drop_index("ix_codebases_group", table_name="codebases")
    op.drop_column("codebases", "group")
