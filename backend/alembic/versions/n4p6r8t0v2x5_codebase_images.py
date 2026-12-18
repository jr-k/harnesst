"""codebase images

Revision ID: n4p6r8t0v2x5
Revises: m3o5q7s9u1w4
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "n4p6r8t0v2x5"
down_revision: str | Sequence[str] | None = "m3o5q7s9u1w4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("codebases", sa.Column("image_revision", sa.Uuid(), nullable=True))
    op.create_table(
        "codebase_images",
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
        sa.Column("codebase_id", sa.Uuid(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("media_type", sa.String(length=50), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.ForeignKeyConstraint(["codebase_id"], ["codebases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("codebase_id", name="uq_codebase_image_codebase_id"),
    )
    op.create_index(
        "ix_codebase_images_codebase_id", "codebase_images", ["codebase_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_codebase_images_codebase_id", table_name="codebase_images")
    op.drop_table("codebase_images")
    op.drop_column("codebases", "image_revision")
