"""token de widgets

`users.widget_token_hash`: el token de larga duracion, de solo lectura, que usan
los widgets del celular. NULL = sin widgets.

Revision ID: f5d7b9c1e3a2
Revises: e4c6a8b0d2f1
Create Date: 2026-12-15
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f5d7b9c1e3a2"
down_revision: str | None = "e4c6a8b0d2f1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("widget_token_hash", sa.String(64), nullable=True))
        batch_op.create_unique_constraint("uq_users_widget_token_hash", ["widget_token_hash"])


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_constraint("uq_users_widget_token_hash", type_="unique")
        batch_op.drop_column("widget_token_hash")
