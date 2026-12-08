"""El diario de un atleta, dia por dia, con sus metas.

Junta tres cosas que viven en tablas distintas: lo que comio (`meal_entries`),
si entreno (sus `set_logs`) y su plan (`athlete_bodies`, `body_weights`,
`nutrition_plans`). Las formulas estan en `app/domain/nutrition.py`; aqui solo
se leen los datos y se arman los dias.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, time, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.dto import MacrosOut, MealOut, NutritionDayOut
from app.domain.nutrition import (
    ActivityLevel,
    Body,
    Overrides,
    Phase,
    Sex,
    Targets,
    age_on,
    daily_targets,
)
from app.models import (
    AthleteBody,
    BodyWeight,
    MealEntry,
    MealSlot,
    Mesocycle,
    NutritionPlan,
    SessionExercise,
    SetLog,
    TrainingSession,
)

#: ponytail: hora local fija del gym. Nicaragua no tiene horario de verano, y
#: hoy todos los atletas estan en el mismo gym. Con atletas en otros paises,
#: la zona pasaria a ser un dato del atleta. No se usa `zoneinfo`: en Windows y
#: en imagenes slim no trae la base de zonas horarias.
MANAGUA = timezone(timedelta(hours=-6))

MEAL_ORDER = {slot.value: i for i, slot in enumerate(MealSlot)}


async def training_days(
    session: AsyncSession, athlete_id: uuid.UUID, start: date, end: date
) -> set[date]:
    """Los dias (hora de Managua) en que el atleta marco al menos un set hecho.

    Cuenta la hora del TELEFONO (`logged_at`), no la de llegada al servidor:
    con la cola offline, un set del sabado puede llegar el lunes. Una sesion
    abierta sin ningun set hecho no cuenta.
    """
    desde = datetime.combine(start - timedelta(days=1), time(), tzinfo=UTC)
    hasta = datetime.combine(end + timedelta(days=2), time(), tzinfo=UTC)
    stamps = (
        await session.execute(
            select(SetLog.logged_at)
            .join(SessionExercise, SessionExercise.id == SetLog.session_exercise_id)
            .join(TrainingSession, TrainingSession.id == SessionExercise.session_id)
            .join(Mesocycle, Mesocycle.id == TrainingSession.mesocycle_id)
            .where(
                Mesocycle.athlete_id == athlete_id,
                SetLog.done.is_(True),
                SetLog.logged_at.is_not(None),
                SetLog.logged_at >= desde,
                SetLog.logged_at < hasta,
            )
        )
    ).scalars()

    days: set[date] = set()
    for stamp in stamps:
        # SQLite devuelve la hora sin zona; siempre se guarda en UTC.
        aware = stamp if stamp.tzinfo is not None else stamp.replace(tzinfo=UTC)
        local = aware.astimezone(MANAGUA).date()
        if start <= local <= end:
            days.add(local)
    return days


def meal_out(row: MealEntry) -> MealOut:
    return MealOut(
        client_id=row.client_id,
        eaten_on=row.eaten_on,
        meal=row.meal,
        food_id=row.food_id,
        food_name=row.food_name,
        grams=row.grams,
        kcal=round(row.kcal, 1),
        protein_g=round(row.protein_g, 1),
        carbs_g=round(row.carbs_g, 1),
        fat_g=round(row.fat_g, 1),
    )


def _macros(t: Targets) -> MacrosOut:
    return MacrosOut(kcal=t.kcal, protein_g=t.protein_g, carbs_g=t.carbs_g, fat_g=t.fat_g)


def _overrides(plan: NutritionPlan | None, training: bool) -> Overrides:
    if plan is None:
        return Overrides()
    prefix = "training" if training else "rest"
    return Overrides(
        kcal=getattr(plan, f"{prefix}_kcal"),
        protein_g=getattr(plan, f"{prefix}_protein_g"),
        carbs_g=getattr(plan, f"{prefix}_carbs_g"),
        fat_g=getattr(plan, f"{prefix}_fat_g"),
    )


async def build_days(
    session: AsyncSession, athlete_id: uuid.UUID, start: date, end: date
) -> list[NutritionDayOut]:
    """Un elemento por dia del rango, tambien los vacios."""
    body = await session.get(AthleteBody, athlete_id)
    plan = await session.get(NutritionPlan, athlete_id)
    weight = (
        await session.execute(
            select(BodyWeight.kg)
            .where(BodyWeight.athlete_id == athlete_id)
            .order_by(BodyWeight.measured_on.desc(), BodyWeight.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    meals = (
        await session.execute(
            select(MealEntry).where(
                MealEntry.athlete_id == athlete_id,
                MealEntry.deleted_at.is_(None),
                MealEntry.eaten_on >= start,
                MealEntry.eaten_on <= end,
            )
        )
    ).scalars()
    by_day: dict[date, list[MealEntry]] = {}
    for m in meals:
        by_day.setdefault(m.eaten_on, []).append(m)

    trained = await training_days(session, athlete_id, start, end)
    phase = Phase(plan.phase) if plan is not None else Phase.MANTENER

    days: list[NutritionDayOut] = []
    day = start
    while day <= end:
        rows = sorted(by_day.get(day, []), key=lambda m: (MEAL_ORDER[m.meal], m.created_at))
        training = day in trained

        targets = None
        if body is not None and weight is not None:
            b = Body(
                sex=Sex(body.sex),
                age_years=age_on(body.birthdate, day),
                height_cm=body.height_cm,
                weight_kg=weight,
                activity=ActivityLevel(body.activity_level),
            )
            targets = _macros(daily_targets(b, phase, training, _overrides(plan, training)))

        totals = MacrosOut(
            kcal=round(sum(m.kcal for m in rows), 1),
            protein_g=round(sum(m.protein_g for m in rows), 1),
            carbs_g=round(sum(m.carbs_g for m in rows), 1),
            fat_g=round(sum(m.fat_g for m in rows), 1),
        )
        days.append(
            NutritionDayOut(
                day=day,
                training_day=training,
                targets=targets,
                totals=totals,
                meals=[meal_out(m) for m in rows],
            )
        )
        day += timedelta(days=1)
    return days
