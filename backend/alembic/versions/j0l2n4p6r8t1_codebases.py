"""codebases

Revision ID: j0l2n4p6r8t1
Revises: i9k1m3o5q7s0
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "j0l2n4p6r8t1"
down_revision: str | Sequence[str] | None = "i9k1m3o5q7s0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _timestamps() -> list[sa.Column]:
    return [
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
    ]


def upgrade() -> None:
    op.create_table(
        "codebases",
        sa.Column("id", sa.Uuid(), nullable=False),
        *_timestamps(),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), server_default="", nullable=False),
        sa.Column("emoji", sa.String(length=10), nullable=True),
        sa.Column("color", sa.String(length=7), nullable=True),
        sa.Column("instructions", sa.Text(), server_default="", nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column(
            "visibility",
            sa.Enum(
                "personal",
                "workspace",
                "teams",
                name="resourcevisibility",
                native_enum=False,
                create_constraint=False,
            ),
            server_default="personal",
            nullable=False,
        ),
        sa.Column(
            "source",
            sa.Enum(
                "git",
                "local",
                name="codebasesource",
                native_enum=False,
                create_constraint=False,
            ),
            nullable=False,
        ),
        sa.Column("git_url", sa.String(length=500), nullable=True),
        sa.Column("git_ref", sa.String(length=200), nullable=True),
        sa.Column("encrypted_token", sa.Text(), nullable=True),
        sa.Column("local_path", sa.Text(), nullable=True),
        sa.Column("sandbox_id", sa.Uuid(), nullable=True),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sandbox_id"], ["sandboxes.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_codebases_workspace_id", "codebases", ["workspace_id"])
    op.create_index("ix_codebases_owner_id", "codebases", ["owner_id"])
    op.create_index("ix_codebases_sandbox_id", "codebases", ["sandbox_id"])

    op.create_table(
        "codebase_teams",
        *_timestamps(),
        sa.Column("codebase_id", sa.Uuid(), nullable=False),
        sa.Column("team_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(["codebase_id"], ["codebases.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("codebase_id", "team_id"),
    )
    op.create_index("ix_codebase_teams_team_id", "codebase_teams", ["team_id"])

    op.add_column("threads", sa.Column("codebase_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_threads_codebase_id_codebases",
        "threads",
        "codebases",
        ["codebase_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_threads_codebase_id", "threads", ["codebase_id"])


def downgrade() -> None:
    op.drop_index("ix_threads_codebase_id", table_name="threads")
    op.drop_constraint(
        "fk_threads_codebase_id_codebases", "threads", type_="foreignkey"
    )
    op.drop_column("threads", "codebase_id")
    op.drop_index("ix_codebase_teams_team_id", table_name="codebase_teams")
    op.drop_table("codebase_teams")
    op.drop_index("ix_codebases_sandbox_id", table_name="codebases")
    op.drop_index("ix_codebases_owner_id", table_name="codebases")
    op.drop_index("ix_codebases_workspace_id", table_name="codebases")
    op.drop_table("codebases")
