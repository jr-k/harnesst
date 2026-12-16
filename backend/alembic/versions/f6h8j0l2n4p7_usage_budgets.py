"""usage budgets

Revision ID: f6h8j0l2n4p7
Revises: e5g7i9k1m3o6
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "f6h8j0l2n4p7"
down_revision: str | Sequence[str] | None = "e5g7i9k1m3o6"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "usage_budgets",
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
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=True),
        sa.Column("scope", sa.String(length=32), nullable=False),
        sa.Column("target", sa.String(length=255), nullable=True),
        sa.Column("period", sa.String(length=16), nullable=False),
        sa.Column("amount", sa.Numeric(14, 2), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_usage_budgets_amount"),
        sa.CheckConstraint(
            "(scope IN ('workspace', 'per_user')) = (target IS NULL)",
            name="ck_usage_budgets_target",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_usage_budgets_workspace_id", "usage_budgets", ["workspace_id"]
    )
    # The former single budget was the workspace's monthly spend.
    op.execute(
        """
        INSERT INTO usage_budgets (id, workspace_id, scope, period, amount)
        SELECT gen_random_uuid(), workspace_id, 'workspace', 'month', monthly_budget
        FROM workspace_usage_settings
        WHERE monthly_budget IS NOT NULL
        """
    )
    op.drop_constraint(
        "ck_workspace_usage_settings_budget", "workspace_usage_settings"
    )
    op.drop_column("workspace_usage_settings", "monthly_budget")


def downgrade() -> None:
    op.add_column(
        "workspace_usage_settings",
        sa.Column("monthly_budget", sa.Numeric(14, 2), nullable=True),
    )
    op.create_check_constraint(
        "ck_workspace_usage_settings_budget",
        "workspace_usage_settings",
        "monthly_budget IS NULL OR monthly_budget > 0",
    )
    op.execute(
        """
        UPDATE workspace_usage_settings AS settings
        SET monthly_budget = budget.amount
        FROM usage_budgets AS budget
        WHERE budget.workspace_id = settings.workspace_id
            AND budget.scope = 'workspace' AND budget.period = 'month'
        """
    )
    op.drop_index("ix_usage_budgets_workspace_id", table_name="usage_budgets")
    op.drop_table("usage_budgets")
