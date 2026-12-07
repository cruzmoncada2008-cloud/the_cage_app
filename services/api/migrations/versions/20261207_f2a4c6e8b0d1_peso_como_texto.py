"""el peso de un set se puede escribir como texto ("banda verde")

En dominadas o fondos asistidos lo que se apunta es la banda, no un peso.
`load_note` guarda ese texto con `weight_kg` en NULL, asi que el motor, el
tonelaje y el e1RM no lo cuentan. NULL en todos los sets que ya existen.

Revision ID: f2a4c6e8b0d1
Revises: e7c9a1b3d5f8
Create Date: 2026-12-07
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "f2a4c6e8b0d1"
down_revision: str | None = "e7c9a1b3d5f8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("set_logs") as batch_op:
        batch_op.add_column(sa.Column("load_note", sa.String(length=60), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("set_logs") as batch_op:
        batch_op.drop_column("load_note")
