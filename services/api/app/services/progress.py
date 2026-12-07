"""Cuanto ha mejorado el atleta: fuerza, volumen y reparto por musculo.

Cruza TODOS sus bloques: la sentadilla de hipertrofia y la de fuerza base son
la misma sentadilla, y la curva tiene que seguir sin cortes al cambiar de fase.

Solo cuentan sesiones CERRADAS y sets hechos de verdad: uno marcado como "no
se hizo" no suma volumen ni fuerza. La fuerza es el e1RM con la formula del
motor (`estimate_e1rm`), el mismo numero que usan las alertas del coach, con
la curva de reps de CADA ejercicio: una variante con pausa larga no reparte las
reps como el movimiento de competicion.

Una variante enlazada a su movimiento de competicion y con ratio lleva ademas,
en cada punto, su equivalente en competicion: e1RM / ratio.

El RIR de cada set: el RPE que apunto el atleta (con decimales: un 7.5 es
RIR 2.5), o si no apunto nada, el RIR pautado de ESA semana. El de la semana
1 no vale: en la S3 de un bloque el RIR suele ser otro.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.domain.alerts import estimate_e1rm
from app.domain.schemas import MuscleGroup
from app.models import (
    ExerciseCatalog,
    Mesocycle,
    MesocycleExercise,
    SessionExercise,
    SetLog,
    TrainingSession,
)
from app.services.planning import reps_of, target_rir_for

#: Semanas que se dibujan. Mas no cabe en la pantalla de un telefono.
WEEKS_SHOWN = 16
#: Ventana del reparto por musculo: un mesociclo corto, no todo el historial.
MUSCLE_WINDOW_DAYS = 28


@dataclass(frozen=True)
class DoneSet:
    """Un set hecho, ya cruzado con su ejercicio y su sesion."""

    session_id: uuid.UUID
    day: date
    exercise_id: uuid.UUID
    exercise_name: str
    muscle: str
    weight_kg: float | None
    reps: int
    rir: float
    rep_curve: float = 1.0
    #: Movimiento de competicion del que es variante, y 1RM variante / 1RM
    #: competicion. Sin los dos no hay equivalente que dar.
    variant_of: str | None = None
    variant_ratio: float | None = None


def rir_from(rpe: str | None, planned: int) -> float:
    """RIR = 10 - RPE, con decimales. Sin RPE legible, el RIR pautado."""
    try:
        value = float((rpe or "").replace(",", "."))
    except ValueError:
        return planned
    if not 1 <= value <= 10:
        return planned
    return 10 - value


def build_progress(sets: list[DoneSet], today: date) -> dict:
    """Agrega los sets en lo que pinta la pantalla de progreso. Pura."""
    # ── Fuerza: el mejor e1RM de cada sesion, por ejercicio ──────────────────
    best: dict[tuple[uuid.UUID, uuid.UUID], dict] = {}
    names: dict[uuid.UUID, DoneSet] = {}
    for s in sets:
        if s.weight_kg is None or s.weight_kg <= 0:
            continue
        names[s.exercise_id] = s
        e1rm = estimate_e1rm(s.weight_kg, s.reps, s.rir, s.rep_curve)
        key = (s.exercise_id, s.session_id)
        if key not in best or e1rm > best[key]["e1rm_kg"]:
            ratio = s.variant_ratio if s.variant_of is not None else None
            best[key] = {
                "day": s.day,
                "e1rm_kg": round(e1rm, 1),
                "competition_e1rm_kg": round(e1rm / ratio, 1) if ratio else None,
                "weight_kg": s.weight_kg,
                "reps": s.reps,
            }

    points: dict[uuid.UUID, list[dict]] = defaultdict(list)
    for (exercise_id, _), p in best.items():
        points[exercise_id].append(p)

    exercises = []
    for exercise_id, ps in points.items():
        ps.sort(key=lambda p: p["day"])
        info = names[exercise_id]
        exercises.append(
            {
                "exercise_id": exercise_id,
                "name": info.exercise_name,
                "muscle": info.muscle,
                "variant_of": info.variant_of if info.variant_ratio else None,
                "points": ps,
                "best_e1rm_kg": max(p["e1rm_kg"] for p in ps),
            }
        )
    # Los basicos primero (es lo que se compite), luego lo mas entrenado.
    exercises.sort(
        key=lambda e: (e["muscle"] != MuscleGroup.BASICOS, -len(e["points"]), e["name"])
    )

    # ── Volumen por semana (lunes a domingo) ─────────────────────────────────
    def monday(d: date) -> date:
        return d - timedelta(days=d.weekday())

    hard_sets: dict[date, int] = defaultdict(int)
    tonnage: dict[date, float] = defaultdict(float)
    sessions: dict[date, set[uuid.UUID]] = defaultdict(set)
    for s in sets:
        w = monday(s.day)
        hard_sets[w] += 1
        sessions[w].add(s.session_id)
        if s.weight_kg is not None:
            tonnage[w] += s.weight_kg * s.reps

    weeks = []
    if hard_sets:
        # Las semanas sin entrenar salen en 0: un hueco tambien es informacion.
        last = monday(today)
        first = max(min(hard_sets), last - timedelta(weeks=WEEKS_SHOWN - 1))
        w = first
        while w <= last:
            weeks.append(
                {
                    "week_start": w,
                    "hard_sets": hard_sets.get(w, 0),
                    "tonnage_kg": round(tonnage.get(w, 0.0)),
                    "sessions": len(sessions.get(w, ())),
                }
            )
            w += timedelta(weeks=1)

    # ── Series por musculo, ultimas 4 semanas. Sin basicos, como el resumen ──
    since = today - timedelta(days=MUSCLE_WINDOW_DAYS)
    per_muscle: dict[str, int] = defaultdict(int)
    for s in sets:
        if s.day > since and s.muscle != MuscleGroup.BASICOS:
            per_muscle[s.muscle] += 1
    muscles = [
        {"muscle": m, "sets": n}
        for m, n in sorted(per_muscle.items(), key=lambda kv: (-kv[1], kv[0]))
    ]

    return {"exercises": exercises, "weeks": weeks, "muscles": muscles}


async def done_sets(session: AsyncSession, athlete_id: uuid.UUID) -> list[DoneSet]:
    """Todos los sets hechos del atleta en sesiones cerradas, de cualquier bloque."""
    found = await session.execute(
        select(SetLog, TrainingSession, MesocycleExercise, ExerciseCatalog)
        .join(SessionExercise, SetLog.session_exercise_id == SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .join(Mesocycle, TrainingSession.mesocycle_id == Mesocycle.id)
        .join(MesocycleExercise, SessionExercise.mesocycle_exercise_id == MesocycleExercise.id)
        .join(ExerciseCatalog, MesocycleExercise.catalog_id == ExerciseCatalog.id)
        .where(
            Mesocycle.athlete_id == athlete_id,
            TrainingSession.completed_at.is_not(None),
            SetLog.done.is_(True),
            SetLog.skip_reason.is_(None),
        )
        .options(selectinload(MesocycleExercise.prescriptions))
    )
    return [
        DoneSet(
            session_id=ts.id,
            day=ts.completed_at.date(),
            exercise_id=cat.id,
            exercise_name=cat.name,
            muscle=cat.muscle,
            weight_kg=log.weight_kg,
            reps=reps_of(log),
            rir=rir_from(log.rpe, target_rir_for(mex, ts.week_number, ts.is_deload)),
            rep_curve=cat.rep_curve,
            variant_of=cat.variant_of.name if cat.variant_of is not None else None,
            variant_ratio=cat.variant_ratio,
        )
        for log, ts, mex, cat in found.all()
    ]
