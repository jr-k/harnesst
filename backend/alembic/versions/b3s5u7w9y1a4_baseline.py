"""baseline schema

Revision ID: b3s5u7w9y1a4
Revises:

The whole migration history squashed into one schema (`alembic/baseline.sql`,
a `pg_dump --schema-only` of the former head) plus the rows a fresh install
starts with. It keeps the former head's revision id: a database already at
that head has nothing to run here, and one behind it must first be upgraded
with the last release that still shipped the full history.
"""

from collections.abc import Sequence
from pathlib import Path

from alembic import op


revision: str = "b3s5u7w9y1a4"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = Path(__file__).resolve().parent.parent / "baseline.sql"

SEED_MODELS = (
    ("openai", "gpt-4o-mini"),
    ("deepseek", "deepseek-v4-flash"),
    ("deepseek", "deepseek-v4-pro"),
    ("anthropic", "claude-haiku-4-5"),
    ("anthropic", "claude-sonnet-4-6"),
    ("anthropic", "claude-sonnet-5"),
    ("google", "gemini-3-flash-preview"),
    ("xiaomi", "mimo-v2.5-pro"),
    ("xiaomi", "mimo-v2.5"),
    ("openrouter", "z-ai/glm-5.2"),
)


def upgrade() -> None:
    op.get_bind().exec_driver_sql(SCHEMA.read_text())

    # The langgraph-checkpoint-postgres migrations the dumped tables include.
    op.execute(
        "INSERT INTO checkpoint_migrations (v) "
        "SELECT generate_series(0, 9)"
    )
    op.execute(
        "INSERT INTO dbhub_control_state "
        "(id, key, desired_revision, applied_revision, last_successful_revision) "
        "VALUES ('00000000-0000-0000-0000-00000000db42', 'global', 0, 0, 0)"
    )
    op.execute(
        "INSERT INTO llm_usage_state (id, tracking_started_at) VALUES (1, now())"
    )
    seed_models = ", ".join(
        f"('{provider}', '{model_id}')" for provider, model_id in SEED_MODELS
    )
    op.execute(
        f"""
        WITH workspace AS (
            INSERT INTO workspaces (id, name)
            VALUES (gen_random_uuid(), 'Default workspace')
            RETURNING id
        )
        INSERT INTO models (id, provider, model_id, is_enabled, workspace_id)
        SELECT gen_random_uuid(), seed.provider, seed.model_id, true, workspace.id
        FROM workspace, (VALUES {seed_models}) AS seed (provider, model_id)
        """
    )


def downgrade() -> None:
    raise NotImplementedError("The baseline cannot be downgraded")
