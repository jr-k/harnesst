"""thread initial prompt

Revision ID: z6b8d0f2h4j7
Revises: y5a7c9e1g3i6
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "z6b8d0f2h4j7"
down_revision: str | Sequence[str] | None = "y5a7c9e1g3i6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("threads", sa.Column("initial_prompt", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("threads", "initial_prompt")
