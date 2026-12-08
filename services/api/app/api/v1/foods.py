"""El catalogo de alimentos del gym.

Uno solo para todo el gym:

- **Todos** lo leen. El movil guarda una copia y la pone al dia con
  `GET /foods?since=...`, para poder buscar alimentos en un sotano sin señal.
- **Los coaches** agregan y corrigen alimentos propios (`custom`): platos
  tipicos, productos de la zona.
- **Las filas del INCAP** son datos de una tabla publicada: solo se les pueden
  agregar porciones caseras. Si un valor esta mal, se crea un `custom`.

Nada se borra de verdad: las comidas pasadas apuntan al alimento, y el movil
necesita enterarse del borrado para quitarlo de su copia.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select

from app.api.deps import NO_ENCONTRADO, ActiveUser, CoachUser, SessionDep
from app.api.dto import FoodIn, FoodOut, FoodsSyncOut
from app.models import Food, FoodSource
from app.models.nutrition import normalize_name

router = APIRouter(prefix="/foods", tags=["alimentos"])

INCAP_SOLO_PORCIONES = HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail="Los alimentos del INCAP no se editan, solo sus porciones",
)

INCAP_NO_SE_BORRA = HTTPException(
    status_code=status.HTTP_403_FORBIDDEN,
    detail="Los alimentos del INCAP no se borran",
)

#: ponytail: margen fijo hacia atras en `serverTime`. Un alimento cuya
#: transaccion confirma justo mientras el movil sincroniza tiene un
#: `updated_at` anterior a esa hora; sin margen, el movil no lo veria nunca.
#: Reenviar unos cuantos repetidos no cuesta nada: el movil hace upsert.
SYNC_OVERLAP = timedelta(minutes=1)


def _now() -> datetime:
    """La marca de tiempo se pone en Python, con microsegundos.

    `func.now()` en SQLite guarda segundos enteros, y la sincronizacion por
    `since` compara contra esta columna: un segundo de resolucion perderia
    cambios hechos dentro del mismo segundo.
    """
    return datetime.now(UTC)


def _to_out(food: Food) -> FoodOut:
    out = FoodOut.model_validate(food)
    out.deleted = food.deleted_at is not None
    return out


@router.get("", response_model=FoodsSyncOut)
async def list_foods(
    session: SessionDep,
    _user: ActiveUser,
    since: Annotated[datetime | None, Query()] = None,
) -> FoodsSyncOut:
    """Sin `since`: la copia completa, sin borrados. Con `since`: lo que cambio
    despues, borrados incluidos (`deleted: true`)."""
    server_time = _now() - SYNC_OVERLAP
    query = select(Food).order_by(Food.name_norm)
    if since is None:
        query = query.where(Food.deleted_at.is_(None))
    else:
        if since.tzinfo is None:
            since = since.replace(tzinfo=UTC)
        query = query.where(Food.updated_at > since.astimezone(UTC))
    foods = (await session.execute(query)).scalars()
    return FoodsSyncOut(foods=[_to_out(f) for f in foods], server_time=server_time)


@router.post("", response_model=FoodOut, status_code=status.HTTP_201_CREATED)
async def create_food(body: FoodIn, session: SessionDep, user: CoachUser) -> FoodOut:
    now = _now()
    food = Food(
        name=body.name.strip(),
        name_norm=normalize_name(body.name),
        source=FoodSource.CUSTOM.value,
        kcal=body.kcal,
        protein_g=body.protein_g,
        carbs_g=body.carbs_g,
        fat_g=body.fat_g,
        portions=[p.model_dump() for p in body.portions],
        created_by_id=user.id,
        created_at=now,
        updated_at=now,
    )
    session.add(food)
    await session.commit()
    return _to_out(food)


async def _live_food(session: SessionDep, food_id: uuid.UUID) -> Food:
    food = await session.get(Food, food_id)
    if food is None or food.deleted_at is not None:
        raise NO_ENCONTRADO
    return food


@router.put("/{food_id}", response_model=FoodOut)
async def update_food(
    food_id: uuid.UUID, body: FoodIn, session: SessionDep, _user: CoachUser
) -> FoodOut:
    food = await _live_food(session, food_id)

    if food.source == FoodSource.INCAP.value:
        same = body.name.strip() == food.name and (
            body.kcal,
            body.protein_g,
            body.carbs_g,
            body.fat_g,
        ) == (food.kcal, food.protein_g, food.carbs_g, food.fat_g)
        if not same:
            raise INCAP_SOLO_PORCIONES
    else:
        food.name = body.name.strip()
        food.name_norm = normalize_name(body.name)
        food.kcal = body.kcal
        food.protein_g = body.protein_g
        food.carbs_g = body.carbs_g
        food.fat_g = body.fat_g

    food.portions = [p.model_dump() for p in body.portions]
    food.updated_at = _now()
    await session.commit()
    return _to_out(food)


@router.delete("/{food_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_food(food_id: uuid.UUID, session: SessionDep, _user: CoachUser) -> Response:
    """Borrado suave: las comidas pasadas lo siguen nombrando."""
    food = await _live_food(session, food_id)
    if food.source == FoodSource.INCAP.value:
        raise INCAP_NO_SE_BORRA
    now = _now()
    food.deleted_at = now
    food.updated_at = now
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
