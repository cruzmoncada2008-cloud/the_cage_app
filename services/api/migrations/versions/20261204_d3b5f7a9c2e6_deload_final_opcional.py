"""el deload de la ultima semana pasa a ser opcional; bloques de 1 semana

Hasta ahora la ultima semana de todo bloque era el deload. Los bloques de un
programa por fases (fuerza base, volumen, peaking, tapering) no lo tienen: su
ultima semana es trabajo pautado, a veces un test de 1RM. Default true: los
bloques que ya existen siguen igual.

Por lo mismo, un bloque puede durar 1 semana (un tapering). El CHECK
`semanas_validas` se reescribe a mano: Alembic no detecta cambios en un CHECK.
La API sigue pidiendo 2 al crear desde la app, donde la ultima es el deload.
El downgrade alarga a 2 los bloques de 1 semana para poder volver al CHECK
viejo; una semana de mas sin sesiones no rompe ningun dato.

Revision ID: d3b5f7a9c2e6
Revises: c9f1a3e5d7b2
Create Date: 2026-12-04
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "d3b5f7a9c2e6"
down_revision: str | None = "c9f1a3e5d7b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.add_column(
            sa.Column("final_deload", sa.Boolean(), nullable=False, server_default=sa.true())
        )
        batch_op.drop_constraint("semanas_validas", type_="check")
        batch_op.create_check_constraint(
            "semanas_validas", "total_weeks >= 1 AND total_weeks <= 24"
        )


def downgrade() -> None:
    op.execute("UPDATE mesocycles SET total_weeks = 2 WHERE total_weeks < 2")
    with op.batch_alter_table("mesocycles") as batch_op:
        batch_op.drop_constraint("semanas_validas", type_="check")
        batch_op.create_check_constraint(
            "semanas_validas", "total_weeks >= 2 AND total_weeks <= 24"
        )
        batch_op.drop_column("final_deload")
