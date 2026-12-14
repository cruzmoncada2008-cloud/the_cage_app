"""deload a mitad de bloque

`mesocycles.deload_week`: una semana de deload que no es la ultima, para
descargar antes de las semanas mas pesadas. NULL = ninguna, asi que los bloques
que ya existen no cambian.

Revision ID: e4c6a8b0d2f1
Revises: c8d2e4f6a1b3
Create Date: 2026-12-14
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e4c6a8b0d2f1"
down_revision: str | None = "c8d2e4f6a1b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.add_column(sa.Column("deload_week", sa.Integer(), nullable=True))
        batch_op.create_check_constraint(
            "deload_dentro_del_bloque",
            "deload_week IS NULL OR (deload_week >= 1 AND deload_week <= total_weeks)",
        )


def downgrade() -> None:
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.drop_constraint("deload_dentro_del_bloque", type_="check")
        batch_op.drop_column("deload_week")
