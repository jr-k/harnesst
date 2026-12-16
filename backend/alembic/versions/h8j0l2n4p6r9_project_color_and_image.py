"""project color and image

Revision ID: h8j0l2n4p6r9
Revises: g7i9k1m3o5q8
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "h8j0l2n4p6r9"
down_revision: str | Sequence[str] | None = "g7i9k1m3o5q8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("color", sa.String(length=7), nullable=True))
    op.add_column("projects", sa.Column("image_revision", sa.Uuid(), nullable=True))
    op.create_table(
        "project_images",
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
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("media_type", sa.String(length=50), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("project_id", name="uq_project_image_project_id"),
    )
    op.create_index("ix_project_images_project_id", "project_images", ["project_id"])


def downgrade() -> None:
    op.drop_index("ix_project_images_project_id", table_name="project_images")
    op.drop_table("project_images")
    op.drop_column("projects", "image_revision")
    op.drop_column("projects", "color")
