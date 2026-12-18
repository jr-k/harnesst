"""project user homes

Revision ID: q7s9u1w3y5a8
Revises: p6r8t0v2x4z7
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "q7s9u1w3y5a8"
down_revision: str | Sequence[str] | None = "p6r8t0v2x4z7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_user_homes",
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
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("project_id", sa.Uuid(), nullable=False),
        sa.Column("context_file_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["project_id"], ["projects.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["context_file_id"], ["project_context_files.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("user_id", "project_id"),
    )
    op.create_index(
        "ix_project_user_homes_project_id",
        "project_user_homes",
        ["project_id"],
    )
    op.create_index(
        "ix_project_user_homes_context_file_id",
        "project_user_homes",
        ["context_file_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_project_user_homes_context_file_id", table_name="project_user_homes"
    )
    op.drop_index("ix_project_user_homes_project_id", table_name="project_user_homes")
    op.drop_table("project_user_homes")
