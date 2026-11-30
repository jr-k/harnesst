"""project context folders and todo lists

Revision ID: g8x0z2b4d6f9
Revises: f7w9y1a3c5e8
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op


revision: str = "g8x0z2b4d6f9"
down_revision: str | Sequence[str] | None = "f7w9y1a3c5e8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "project_context_files",
        sa.Column(
            "kind",
            sa.String(length=8),
            nullable=False,
            server_default="markdown",
        ),
    )
    op.add_column(
        "project_context_files",
        sa.Column(
            "todo_items",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
    )
    op.create_table(
        "project_context_folders",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("path", sa.String(length=500), nullable=False),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "project_id", "path", name="uq_project_context_folder_path"
        ),
    )
    op.create_index(
        "ix_project_context_folders_project_id",
        "project_context_folders",
        ["project_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_project_context_folders_project_id",
        table_name="project_context_folders",
    )
    op.drop_table("project_context_folders")
    op.drop_column("project_context_files", "todo_items")
    op.drop_column("project_context_files", "kind")
