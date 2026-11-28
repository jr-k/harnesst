"""rename auxilia identifiers to harnesst

Revision ID: c4t6v8x0z2b5
Revises: b3s5u7w9y1a4

Databases created from the baseline already use the new column names; only
those carried over from the full history still have the former ones.
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "c4t6v8x0z2b5"
down_revision: str | Sequence[str] | None = "b3s5u7w9y1a4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

LINK_SETTING_TABLES = (
    "agent_slack_bots",
    "agent_telegram_bots",
    "agent_whatsapp_connections",
)
OAUTH_SCOPE_TABLES = ("mcp_oauth_authorization_requests", "mcp_oauth_grants")


def _rename_scope_elements(old: str, new: str) -> None:
    for table in OAUTH_SCOPE_TABLES:
        op.execute(
            sa.text(
                f"UPDATE {table} SET scopes = ("  # noqa: S608 - constant table names
                "SELECT jsonb_agg(CASE WHEN scope = :old THEN :new ELSE scope END) "
                "FROM jsonb_array_elements_text(scopes) AS scope"
                ") WHERE scopes ? :old"
            ).bindparams(old=old, new=new)
        )
    op.execute(
        sa.text(
            "UPDATE mcp_oauth_clients SET metadata_json = jsonb_set("
            "metadata_json, '{scope}', to_jsonb(regexp_replace("
            "metadata_json->>'scope', '\\m' || :old || '\\M', :new, 'g')))"
            " WHERE metadata_json->>'scope' ~ ('\\m' || :old || '\\M')"
        ).bindparams(old=old, new=new)
    )


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    for table in LINK_SETTING_TABLES:
        columns = {column["name"] for column in inspector.get_columns(table)}
        if "show_auxilia_link" in columns:
            op.alter_column(
                table, "show_auxilia_link", new_column_name="show_harnesst_link"
            )

    op.execute(
        "UPDATE instance_appearance SET app_name = 'harnesst' "
        "WHERE app_name = 'auxilia'"
    )
    _rename_scope_elements("auxilia", "harnesst")


def downgrade() -> None:
    for table in LINK_SETTING_TABLES:
        op.alter_column(
            table, "show_harnesst_link", new_column_name="show_auxilia_link"
        )
    op.execute(
        "UPDATE instance_appearance SET app_name = 'auxilia' "
        "WHERE app_name = 'harnesst'"
    )
    _rename_scope_elements("harnesst", "auxilia")
