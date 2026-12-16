"""project groups

Revision ID: e5g7i9k1m3o6
Revises: d4f6h8j0l2n5
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "e5g7i9k1m3o6"
down_revision: str | Sequence[str] | None = "d4f6h8j0l2n5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("group", sa.String(length=255), nullable=True))
    op.create_index("ix_projects_group", "projects", ["group"])


def downgrade() -> None:
    op.drop_index("ix_projects_group", table_name="projects")
    op.drop_column("projects", "group")
