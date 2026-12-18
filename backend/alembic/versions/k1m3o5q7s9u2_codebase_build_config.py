"""codebase build config

Revision ID: k1m3o5q7s9u2
Revises: j0l2n4p6r8t1
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "k1m3o5q7s9u2"
down_revision: str | Sequence[str] | None = "j0l2n4p6r8t1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "codebases",
        sa.Column("build_config", postgresql.JSONB(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("codebases", "build_config")
