"""thread search texts

Revision ID: w3y5a7c9e1g4
Revises: v2x4z6b8d0f3
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op


revision: str = "w3y5a7c9e1g4"
down_revision: str | Sequence[str] | None = "v2x4z6b8d0f3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "thread_search_texts",
        sa.Column("thread_id", sa.String(), nullable=False),
        sa.Column("response_version", sa.BigInteger(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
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
        sa.ForeignKeyConstraint(["thread_id"], ["threads.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("thread_id"),
    )
    # A trigram index serves the `LIKE '%term%'` of the search. Optional: a
    # server without the extension (or the right to create it) searches by scan.
    bind = op.get_bind()
    available = bind.execute(
        sa.text("SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm'")
    ).scalar()
    if not available:
        return
    savepoint = bind.begin_nested()
    try:
        bind.execute(sa.text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        bind.execute(
            sa.text(
                "CREATE INDEX ix_thread_search_texts_content_trgm "
                "ON thread_search_texts USING gin (content gin_trgm_ops)"
            )
        )
        savepoint.commit()
    except sa.exc.DBAPIError:
        savepoint.rollback()


def downgrade() -> None:
    op.drop_table("thread_search_texts")
