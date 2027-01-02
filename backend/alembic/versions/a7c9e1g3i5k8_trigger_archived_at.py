"""trigger archived at

Revision ID: a7c9e1g3i5k8
Revises: z6b8d0f2h4j7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "a7c9e1g3i5k8"
down_revision: str | Sequence[str] | None = "z6b8d0f2h4j7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "triggers",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        "ck_triggers_archived_paused",
        "triggers",
        "archived_at IS NULL OR NOT is_active",
    )


def downgrade() -> None:
    op.drop_constraint("ck_triggers_archived_paused", "triggers", type_="check")
    op.drop_column("triggers", "archived_at")
