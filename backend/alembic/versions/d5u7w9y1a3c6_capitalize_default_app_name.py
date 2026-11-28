"""capitalize the default application name

Revision ID: d5u7w9y1a3c6
Revises: c4t6v8x0z2b5
"""

from collections.abc import Sequence

from alembic import op


revision: str = "d5u7w9y1a3c6"
down_revision: str | Sequence[str] | None = "c4t6v8x0z2b5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE instance_appearance SET app_name = 'Harnesst' "
        "WHERE app_name = 'harnesst'"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE instance_appearance SET app_name = 'harnesst' "
        "WHERE app_name = 'Harnesst'"
    )
