"""Biblioteca de ejercicios.

Leer lo puede cualquiera autenticado. Crear, solo un coach: el catalogo es
material de trabajo suyo, y dejar que cada atleta invente ejercicios llenaria
la tabla de duplicados en una semana.

Como se comporta una variante frente a su movimiento de competicion (curva de
reps, "variante de" y ratio) lo ajusta tambien un coach, en los ejercicios del
sistema y en los suyos. Los del sistema son de todo el gimnasio: el ratio que
se fije ahi vale para todos sus atletas.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import or_, select

from app.api.deps import NO_ENCONTRADO, ActiveUser, CoachUser, SessionDep
from app.api.dto import ExerciseCatalogIn, ExerciseCatalogOut, ExerciseVariantIn
from app.models import ExerciseCatalog, User

router = APIRouter(prefix="/exercises", tags=["catalog"])


def _visible(user: User):  # type: ignore[no-untyped-def]
    """Los del sistema (created_by NULL) mas los propios de este usuario."""
    return or_(
        ExerciseCatalog.created_by_id.is_(None), ExerciseCatalog.created_by_id == user.id
    )


@router.get("", response_model=list[ExerciseCatalogOut])
async def list_exercises(user: ActiveUser, session: SessionDep) -> list[ExerciseCatalog]:
    found = await session.execute(
        select(ExerciseCatalog)
        .where(_visible(user))
        .order_by(ExerciseCatalog.muscle, ExerciseCatalog.name)
    )
    return list(found.scalars().unique())


@router.post("", response_model=ExerciseCatalogOut, status_code=status.HTTP_201_CREATED)
async def create_exercise(
    body: ExerciseCatalogIn, coach: CoachUser, session: SessionDep
) -> ExerciseCatalog:
    if body.rep_hi < body.rep_lo:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="El tope del rango de reps no puede ser menor que el suelo",
        )

    row = ExerciseCatalog(
        name=body.name,
        muscle=body.muscle.value,
        equipment=body.equipment,
        rep_lo=body.rep_lo,
        rep_hi=body.rep_hi,
        target_rir=body.target_rir,
        load_increment_kg=body.load_increment_kg,
        created_by_id=coach.id,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return row


@router.put("/{exercise_id}/variant", response_model=ExerciseCatalogOut)
async def set_variant(
    exercise_id: uuid.UUID, body: ExerciseVariantIn, coach: CoachUser, session: SessionDep
) -> ExerciseCatalog:
    row = await session.scalar(
        select(ExerciseCatalog).where(ExerciseCatalog.id == exercise_id, _visible(coach))
    )
    if row is None:
        raise NO_ENCONTRADO

    if body.variant_of_id is not None:
        parent = await session.scalar(
            select(ExerciseCatalog).where(
                ExerciseCatalog.id == body.variant_of_id, _visible(coach)
            )
        )
        if parent is None:
            raise NO_ENCONTRADO
        # Un solo nivel: la variante cuelga de un movimiento de competicion, no
        # de otra variante, y lo que ya es "competicion" de otros no se vuelve
        # variante. Asi no hay cadenas ni ciclos que recorrer.
        if parent.id == row.id or parent.variant_of_id is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Una variante solo puede colgar de un movimiento de competicion",
            )
        children = await session.scalar(
            select(ExerciseCatalog.id).where(ExerciseCatalog.variant_of_id == row.id).limit(1)
        )
        if children is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este ejercicio ya es el movimiento de competicion de otras variantes",
            )

    row.rep_curve = body.rep_curve
    row.variant_of_id = body.variant_of_id
    row.variant_ratio = body.variant_ratio
    await session.commit()
    await session.refresh(row)
    return row
