"""motivo de un set que no se hizo

Columna opcional: los sets que ya existen quedan sin motivo.

Revision ID: a3d5f7b9c1e4
Revises: f1a9c3e5b7d2
Create Date: 2026-11-26
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a3d5f7b9c1e4"
down_revision: str | None = "f1a9c3e5b7d2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("set_logs") as batch_op:
        batch_op.add_column(sa.Column("skip_reason", sa.String(length=200), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("set_logs") as batch_op:
        batch_op.drop_column("skip_reason")
