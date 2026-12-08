"""Nutricion de un atleta: su cuerpo, su peso, su plan y su diario.

Quien puede que:

- **El atleta**: llenar su perfil corporal, apuntar su peso y registrar lo que
  come. NO toca su plan: la fase y las metas las pauta el coach, igual que el
  resto de su programacion.
- **El coach que lo lleva**: todo lo de arriba menos registrar comidas, mas
  fijar la fase y las metas.
- **El admin**: leer.
- **Cualquier otro**: 404.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.api.deps import NO_ENCONTRADO, ActiveUser, SessionDep, readable_athlete
from app.api.dto import (
    BodyIn,
    BodyOut,
    MealIn,
    MealOut,
    NutritionDayOut,
    NutritionPlanIn,
    NutritionPlanOut,
    WeightIn,
    WeightOut,
)
from app.domain.nutrition import Phase
from app.models import AthleteBody, BodyWeight, Food, MealEntry, NutritionPlan, User, UserRole
from app.services.nutrition import build_days, meal_out

router = APIRouter(prefix="/athletes", tags=["nutricion"])

SOLO_EL_COACH = HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail="Las metas las ajusta tu coach",
)


async def _athlete_or_coach(session: SessionDep, user: User, athlete_id: uuid.UUID) -> User:
    """Para escribir el cuerpo y el peso: el propio atleta o su coach.

    El admin lee pero no escribe aqui: no tiene app movil y no es quien pesa al
    atleta.
    """
    athlete = await readable_athlete(session, user, athlete_id)
    if user.role == UserRole.ADMIN:
        raise NO_ENCONTRADO
    return athlete


# ── Perfil corporal ──────────────────────────────────────────────────────────


@router.get("/{athlete_id}/body", response_model=BodyOut | None)
async def get_body(
    athlete_id: uuid.UUID, session: SessionDep, user: ActiveUser
) -> BodyOut | None:
    """None si todavia no lo ha llenado: la app lo pide antes de mostrar metas."""
    await readable_athlete(session, user, athlete_id)
    row = await session.get(AthleteBody, athlete_id)
    return BodyOut.model_validate(row) if row is not None else None


@router.put("/{athlete_id}/body", response_model=BodyOut)
async def put_body(
    athlete_id: uuid.UUID, body: BodyIn, session: SessionDep, user: ActiveUser
) -> BodyOut:
    await _athlete_or_coach(session, user, athlete_id)
    row = await session.get(AthleteBody, athlete_id)
    if row is None:
        row = AthleteBody(athlete_id=athlete_id)
        session.add(row)
    row.sex = body.sex.value
    row.birthdate = body.birthdate
    row.height_cm = body.height_cm
    row.activity_level = body.activity_level.value
    await session.commit()
    return BodyOut.model_validate(row)


# ── Peso ─────────────────────────────────────────────────────────────────────


@router.post(
    "/{athlete_id}/weights",
    response_model=WeightOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_weight(
    athlete_id: uuid.UUID,
    body: WeightIn,
    session: SessionDep,
    user: ActiveUser,
    response: Response,
) -> WeightOut:
    """Idempotente por `clientId`: el reenvio devuelve 200 con el original."""
    await _athlete_or_coach(session, user, athlete_id)

    existing = (
        await session.execute(select(BodyWeight).where(BodyWeight.client_id == body.client_id))
    ).scalar_one_or_none()
    if existing is not None:
        if existing.athlete_id != athlete_id:
            raise NO_ENCONTRADO
        response.status_code = status.HTTP_200_OK
        return WeightOut.model_validate(existing)

    row = BodyWeight(
        client_id=body.client_id,
        athlete_id=athlete_id,
        measured_on=body.measured_on,
        kg=body.kg,
    )
    session.add(row)
    await session.commit()
    return WeightOut.model_validate(row)


@router.get("/{athlete_id}/weights", response_model=list[WeightOut])
async def list_weights(
    athlete_id: uuid.UUID,
    session: SessionDep,
    user: ActiveUser,
    limit: Annotated[int, Query(ge=1, le=365)] = 30,
) -> list[WeightOut]:
    """Del mas reciente al mas viejo, por fecha de la medicion."""
    await readable_athlete(session, user, athlete_id)
    rows = (
        await session.execute(
            select(BodyWeight)
            .where(BodyWeight.athlete_id == athlete_id)
            .order_by(BodyWeight.measured_on.desc(), BodyWeight.created_at.desc())
            .limit(limit)
        )
    ).scalars()
    return [WeightOut.model_validate(r) for r in rows]


# ── Plan del coach ───────────────────────────────────────────────────────────


@router.get("/{athlete_id}/nutrition-plan", response_model=NutritionPlanOut)
async def get_plan(
    athlete_id: uuid.UUID, session: SessionDep, user: ActiveUser
) -> NutritionPlanOut:
    """Sin plan guardado, el de por defecto: mantener y todo calculado."""
    await readable_athlete(session, user, athlete_id)
    row = await session.get(NutritionPlan, athlete_id)
    if row is None:
        return NutritionPlanOut(phase=Phase.MANTENER)
    return NutritionPlanOut.model_validate(row)


@router.put("/{athlete_id}/nutrition-plan", response_model=NutritionPlanOut)
async def put_plan(
    athlete_id: uuid.UUID, body: NutritionPlanIn, session: SessionDep, user: ActiveUser
) -> NutritionPlanOut:
    if user.role == UserRole.ATHLETE:
        raise SOLO_EL_COACH if user.id == athlete_id else NO_ENCONTRADO
    await readable_athlete(session, user, athlete_id)
    if user.role != UserRole.COACH:
        raise NO_ENCONTRADO

    row = await session.get(NutritionPlan, athlete_id)
    if row is None:
        row = NutritionPlan(athlete_id=athlete_id)
        session.add(row)
    for field, value in body.model_dump().items():
        setattr(row, field, value.value if isinstance(value, Phase) else value)
    row.set_by_id = user.id
    await session.commit()
    return NutritionPlanOut.model_validate(row)


# ── Diario de comidas ────────────────────────────────────────────────────────

SOLO_EL_ATLETA = HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail="Las comidas las registra el atleta",
)

#: Un mes como maximo por consulta: la pantalla del coach pide una semana.
MAX_DAYS = 31


def _own_meals(user: User, athlete_id: uuid.UUID) -> None:
    """Solo el propio atleta registra comidas. El coach las ve, no las escribe."""
    if user.role == UserRole.ATHLETE and user.id == athlete_id:
        return
    if user.role == UserRole.COACH:
        raise SOLO_EL_ATLETA
    raise NO_ENCONTRADO


@router.get("/{athlete_id}/nutrition/days", response_model=list[NutritionDayOut])
async def nutrition_days(
    athlete_id: uuid.UUID,
    session: SessionDep,
    user: ActiveUser,
    start: Annotated[date, Query(alias="from")],
    end: Annotated[date, Query(alias="to")],
) -> list[NutritionDayOut]:
    await readable_athlete(session, user, athlete_id)
    if end < start or (end - start).days >= MAX_DAYS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"El rango tiene que ir de 1 a {MAX_DAYS} dias",
        )
    return await build_days(session, athlete_id, start, end)


@router.post("/{athlete_id}/meals", response_model=MealOut)
async def upsert_meal(
    athlete_id: uuid.UUID, body: MealIn, session: SessionDep, user: ActiveUser
) -> MealOut:
    """Crea o reemplaza la comida de ese `clientId`.

    Nunca falla por algo que cambio en el servidor despues de que el atleta la
    registro: un alimento borrado se sigue aceptando, porque la cola del movil
    descartaria un 4xx y la comida se perderia.
    """
    _own_meals(user, athlete_id)

    food = await session.get(Food, body.food_id)
    if food is None:
        raise NO_ENCONTRADO

    row = (
        await session.execute(select(MealEntry).where(MealEntry.client_id == body.client_id))
    ).scalar_one_or_none()
    if row is not None and row.athlete_id != athlete_id:
        raise NO_ENCONTRADO
    if row is None:
        row = MealEntry(client_id=body.client_id, athlete_id=athlete_id)
        session.add(row)

    factor = body.grams / 100
    row.eaten_on = body.eaten_on
    row.meal = body.meal
    row.food_id = food.id
    row.grams = body.grams
    row.food_name = food.name
    row.kcal = food.kcal * factor
    row.protein_g = food.protein_g * factor
    row.carbs_g = food.carbs_g * factor
    row.fat_g = food.fat_g * factor
    row.deleted_at = None
    await session.commit()
    return meal_out(row)


@router.delete("/{athlete_id}/meals/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_meal(
    athlete_id: uuid.UUID, client_id: str, session: SessionDep, user: ActiveUser
) -> Response:
    """Borrado suave. 204 siempre, tambien si no existe o ya estaba borrada:
    el reenvio de la cola tiene que poder repetirse sin error."""
    _own_meals(user, athlete_id)
    row = (
        await session.execute(
            select(MealEntry).where(
                MealEntry.client_id == client_id, MealEntry.athlete_id == athlete_id
            )
        )
    ).scalar_one_or_none()
    if row is not None and row.deleted_at is None:
        row.deleted_at = datetime.now(UTC)
        await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
