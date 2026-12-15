"""workspace OIDC authentication

Revision ID: c3e5g7i9k1m4
Revises: b2d4f6h8j0l3
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "c3e5g7i9k1m4"
down_revision: str | Sequence[str] | None = "b2d4f6h8j0l3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "workspace_authentication", "google_exclusive", new_column_name="sso_exclusive"
    )
    op.add_column(
        "workspace_authentication",
        sa.Column(
            "oidc_enabled", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
    )
    op.add_column(
        "workspace_authentication",
        sa.Column("oidc_display_name", sa.Text(), nullable=True),
    )
    op.add_column(
        "workspace_authentication", sa.Column("oidc_issuer", sa.Text(), nullable=True)
    )
    op.add_column(
        "workspace_authentication", sa.Column("oidc_scopes", sa.Text(), nullable=True)
    )
    op.add_column(
        "workspace_authentication",
        sa.Column(
            "oidc_allow_unverified_email",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
    )
    op.add_column(
        "workspace_authentication",
        sa.Column("oidc_client_id_encrypted", sa.Text(), nullable=True),
    )
    op.add_column(
        "workspace_authentication",
        sa.Column("oidc_client_secret_encrypted", sa.Text(), nullable=True),
    )
    op.create_check_constraint(
        "ck_workspace_authentication_oidc_pair",
        "workspace_authentication",
        "(oidc_client_id_encrypted IS NULL) = (oidc_client_secret_encrypted IS NULL)",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_workspace_authentication_oidc_pair",
        "workspace_authentication",
        type_="check",
    )
    op.drop_column("workspace_authentication", "oidc_client_secret_encrypted")
    op.drop_column("workspace_authentication", "oidc_client_id_encrypted")
    op.drop_column("workspace_authentication", "oidc_allow_unverified_email")
    op.drop_column("workspace_authentication", "oidc_scopes")
    op.drop_column("workspace_authentication", "oidc_issuer")
    op.drop_column("workspace_authentication", "oidc_display_name")
    op.drop_column("workspace_authentication", "oidc_enabled")
    op.alter_column(
        "workspace_authentication", "sso_exclusive", new_column_name="google_exclusive"
    )
