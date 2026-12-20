"""project context documents

Revision ID: t0v2x4z6b8d1
Revises: s9u1w3y5a7c0
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "t0v2x4z6b8d1"
down_revision: str | Sequence[str] | None = "s9u1w3y5a7c0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "project_context_files",
        sa.Column("media_type", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "project_context_files",
        sa.Column("original_size", sa.Integer(), nullable=True),
    )
    op.add_column(
        "project_context_files",
        sa.Column("page_count", sa.Integer(), nullable=True),
    )
    op.create_table(
        "project_context_originals",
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
        sa.Column("file_id", sa.Uuid(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.ForeignKeyConstraint(
            ["file_id"], ["project_context_files.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("file_id"),
    )


def downgrade() -> None:
    op.drop_table("project_context_originals")
    op.execute("DELETE FROM project_context_files WHERE kind = 'document'")
    op.drop_column("project_context_files", "page_count")
    op.drop_column("project_context_files", "original_size")
    op.drop_column("project_context_files", "media_type")
