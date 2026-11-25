"""el atleta pone la carga en todo el bloque

Columna nueva con default false: los bloques que ya existen siguen igual.

Revision ID: f1a9c3e5b7d2
Revises: e8a4c2f7b9d1
Create Date: 2026-11-25
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f1a9c3e5b7d2"
down_revision: str | None = "e8a4c2f7b9d1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.add_column(
            sa.Column(
                "athlete_picks_load", sa.Boolean(), nullable=False, server_default=sa.false()
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.drop_column("athlete_picks_load")
