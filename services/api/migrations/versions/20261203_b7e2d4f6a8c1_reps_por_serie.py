"""reps por serie ("2x6 + 1x8 + 1x10")

Columna opcional `prescriptions.set_reps`. Ademas rellena el esquema de los
ejercicios que ya lo tienen escrito en la nota del coach: hasta ahora la app
solo guardaba un rango por semana y lo mostraba como 6-10 en todas las series.

- "Todas las semanas: 1x6-8 + 1x8-10" o un esquema suelto -> la base del bloque.
- "S2: 2x6 + 1x8" -> solo esa semana.
- Un solo termino ("S1: 3x8-10") no se toca: eso ya lo cuentan sets y rango.

Revision ID: b7e2d4f6a8c1
Revises: a3d5f7b9c1e4
Create Date: 2026-12-03
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "b7e2d4f6a8c1"
down_revision: str | None = "a3d5f7b9c1e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

DEFAULT_REST_SECONDS = 150

# Un termino "2x10-12". Lo que le sigue como "+10+10" (sin "x") son las
# bajadas de un drop set de esa misma serie, no series nuevas.
_TERM = r"(\d+)\s*[x×X]\s*(\d+)(?:\s*[-–]\s*(\d+))?(?!\d)(?:\s*\+\s*\d+(?![\d\s]*[x×X]))*"
# Dos o mas terminos unidos por "+", y que no siga otro "+" (un "1xAMRAP"
# detras dejaria el esquema a medias: mejor no tocarlo).
_EXPR = re.compile(rf"(?:\bS(\d+)\s*:\s*)?({_TERM}(?:\s*\+\s*{_TERM})+)(?!\s*\+)")


def parse_note(note: str | None) -> dict[int | None, list[list[int]]]:
    """{semana o None para todo el bloque: [[lo, hi], ...] una por serie}."""
    out: dict[int | None, list[list[int]]] = {}
    for m in _EXPR.finditer(note or ""):
        scheme: list[list[int]] = []
        for t in re.finditer(_TERM, m.group(2)):
            n, lo = int(t.group(1)), int(t.group(2))
            hi = int(t.group(3)) if t.group(3) else lo
            scheme += [[lo, hi]] * n
        if not 2 <= len(scheme) <= 20 or len({tuple(r) for r in scheme}) == 1:
            continue
        if not all(1 <= lo <= hi <= 100 for lo, hi in scheme):
            continue
        week = int(m.group(1)) if m.group(1) else None
        out.setdefault(week, scheme)
    return out


def upgrade() -> None:
    with op.batch_alter_table("prescriptions") as batch_op:
        batch_op.add_column(sa.Column("set_reps", sa.JSON(), nullable=True))

    mex = sa.table(
        "mesocycle_exercises",
        sa.column("id", sa.Uuid),
        sa.column("mesocycle_id", sa.Uuid),
        sa.column("note", sa.Text),
    )
    meso = sa.table(
        "mesocycles", sa.column("id", sa.Uuid), sa.column("total_weeks", sa.Integer)
    )
    pres = sa.table(
        "prescriptions",
        sa.column("id", sa.Uuid),
        sa.column("mesocycle_exercise_id", sa.Uuid),
        sa.column("week_number", sa.Integer),
        sa.column("rest_seconds", sa.Integer),
        sa.column("set_reps", sa.JSON),
    )
    bind = op.get_bind()
    found = bind.execute(
        sa.select(mex.c.id, mex.c.note, meso.c.total_weeks)
        .join(meso, meso.c.id == mex.c.mesocycle_id)
        .where(mex.c.note.is_not(None))
    ).all()
    for mex_id, note, total_weeks in found:
        schemes = parse_note(note)
        if not schemes:
            continue
        if None in schemes and total_weeks not in schemes:
            # La ultima semana es el deload: "todas las semanas" no la incluye.
            # `[]` la deja sin esquema aunque la base lo tenga.
            schemes[total_weeks] = []
        rows = {
            r.week_number: r
            for r in bind.execute(
                sa.select(pres.c.id, pres.c.week_number, pres.c.rest_seconds).where(
                    pres.c.mesocycle_exercise_id == mex_id
                )
            )
        }
        base_rest = rows[None].rest_seconds if None in rows else DEFAULT_REST_SECONDS
        for week, scheme in schemes.items():
            if week in rows:
                bind.execute(
                    pres.update().where(pres.c.id == rows[week].id).values(set_reps=scheme)
                )
            else:
                # Fila nueva con el descanso que ya regia esa semana: si no, el
                # esquema cambiaria tambien el descanso.
                bind.execute(
                    pres.insert().values(
                        id=uuid.uuid4(),
                        mesocycle_exercise_id=mex_id,
                        week_number=week,
                        rest_seconds=base_rest,
                        set_reps=scheme,
                    )
                )


def downgrade() -> None:
    with op.batch_alter_table("prescriptions") as batch_op:
        batch_op.drop_column("set_reps")
