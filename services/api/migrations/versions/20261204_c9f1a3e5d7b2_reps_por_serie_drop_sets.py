"""reps por serie: corrige los drop sets mal leidos

La primera pasada (b7e2d4f6a8c1) leyo "2x10-12 + 1x10+10+10" como tres
series de 10-12, 10-12 y 1: el "+10+10" del drop set la confundio. Ahora esas
bajadas son parte de la ultima serie, y el esquema queda 10-12, 10-12, 10.

Solo se rehacen las filas que siguen teniendo EXACTAMENTE lo que escribio la
primera pasada: si el coach ya cambio una a mano, se respeta.

Revision ID: c9f1a3e5d7b2
Revises: b7e2d4f6a8c1
Create Date: 2026-12-04
"""

from __future__ import annotations

import re
import uuid
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c9f1a3e5d7b2"
down_revision: str | None = "b7e2d4f6a8c1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_OLD_TERM = r"(\d+)\s*[x×X]\s*(\d+)(?:\s*[-–]\s*(\d+))?"
_NEW_TERM = r"(\d+)\s*[x×X]\s*(\d+)(?:\s*[-–]\s*(\d+))?(?!\d)(?:\s*\+\s*\d+(?![\d\s]*[x×X]))*"


def _parser(term: str):
    expr = re.compile(rf"(?:\bS(\d+)\s*:\s*)?({term}(?:\s*\+\s*{term})+)(?!\s*\+)")

    def parse(note: str | None, total_weeks: int) -> dict[int | None, list[list[int]]]:
        out: dict[int | None, list[list[int]]] = {}
        for m in expr.finditer(note or ""):
            scheme: list[list[int]] = []
            for t in re.finditer(term, m.group(2)):
                n, lo = int(t.group(1)), int(t.group(2))
                hi = int(t.group(3)) if t.group(3) else lo
                scheme += [[lo, hi]] * n
            if not 2 <= len(scheme) <= 20 or len({tuple(r) for r in scheme}) == 1:
                continue
            if not all(1 <= lo <= hi <= 100 for lo, hi in scheme):
                continue
            out.setdefault(int(m.group(1)) if m.group(1) else None, scheme)
        if None in out and total_weeks not in out:
            out[total_weeks] = []
        return out

    return parse


parse_old = _parser(_OLD_TERM)
parse_new = _parser(_NEW_TERM)


def upgrade() -> None:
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
        old, new = parse_old(note, total_weeks), parse_new(note, total_weeks)
        if old == new:
            continue
        rows = {
            r.week_number: r
            for r in bind.execute(
                sa.select(
                    pres.c.id, pres.c.week_number, pres.c.rest_seconds, pres.c.set_reps
                ).where(pres.c.mesocycle_exercise_id == mex_id)
            )
        }
        for week in old.keys() | new.keys():
            row = rows.get(week)
            # Lo que la primera pasada escribio y nadie toco, o lo que no pudo leer.
            untouched = row is not None and (
                row.set_reps == old[week] if week in old else row.set_reps is None
            )
            if untouched:
                bind.execute(
                    pres.update().where(pres.c.id == row.id).values(set_reps=new.get(week))
                )
            elif row is None and week in new:
                base_rest = rows[None].rest_seconds if None in rows else 150
                bind.execute(
                    pres.insert().values(
                        id=uuid.uuid4(),
                        mesocycle_exercise_id=mex_id,
                        week_number=week,
                        rest_seconds=base_rest,
                        set_reps=new[week],
                    )
                )


def downgrade() -> None:
    """Nada que deshacer: la columna la quita la migracion anterior."""
