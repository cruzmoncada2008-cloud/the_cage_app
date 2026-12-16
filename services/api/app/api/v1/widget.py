"""Widgets del celular: un resumen de hoy con un token que no caduca.

El access token dura 30 minutos y un widget no puede iniciar sesion, asi que
los widgets usan su propio token:

- Lo genera el atleta, ya con sesion iniciada (`POST /widget/token`). Se ve una
  sola vez; la base guarda su SHA-256, igual que los refresh tokens.
- Solo sirve para `GET /widget`, que no escribe nada. Si se filtra, lo peor
  que pasa es que alguien lee el resumen del dia.
- Generar otro invalida el anterior; `DELETE /widget/token` lo apaga.
- Pasa por las mismas puertas que la app: cuenta activa, contrasena ya
  cambiada y periodo pagado vigente.
"""

from __future__ import annotations

import secrets
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy import select

from app.api.deps import (
    CAMBIO_DE_CONTRASENA_PENDIENTE,
    CREDENCIALES_INVALIDAS,
    PAGO_PENDIENTE,
    SOLO_ATLETA,
    ActiveUser,
    SessionDep,
    bearer,
)
from app.api.dto import WidgetOut, WidgetTokenOut, WidgetTrainingOut
from app.core.security import hash_refresh_token
from app.models import User, UserRole
from app.services.membership import access_status
from app.services.nutrition import MANAGUA, build_days, latest_weight
from app.services.schedule import active_mesocycle, day_names, next_up, open_session

router = APIRouter(prefix="/widget", tags=["widget"])


@router.post("/token", response_model=WidgetTokenOut, status_code=status.HTTP_201_CREATED)
async def create_token(session: SessionDep, user: ActiveUser) -> WidgetTokenOut:
    if user.role != UserRole.ATHLETE:
        raise SOLO_ATLETA
    token = secrets.token_urlsafe(32)
    user.widget_token_hash = hash_refresh_token(token)
    await session.commit()
    return WidgetTokenOut(token=token)


@router.delete("/token", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_token(session: SessionDep, user: ActiveUser) -> Response:
    user.widget_token_hash = None
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def widget_user(
    session: SessionDep,
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)] = None,
) -> User:
    if creds is None or not creds.credentials:
        raise CREDENCIALES_INVALIDAS
    user = (
        await session.execute(
            select(User).where(User.widget_token_hash == hash_refresh_token(creds.credentials))
        )
    ).scalar_one_or_none()
    if user is None or not user.is_active:
        raise CREDENCIALES_INVALIDAS
    if user.must_change_password:
        raise CAMBIO_DE_CONTRASENA_PENDIENTE
    if not (await access_status(session, user)).allowed:
        raise PAGO_PENDIENTE
    return user


@router.get("", response_model=WidgetOut)
async def widget(session: SessionDep, user: Annotated[User, Depends(widget_user)]) -> WidgetOut:
    today = datetime.now(MANAGUA).date()
    (day,) = await build_days(session, user.id, today, today)
    return WidgetOut(
        day=today,
        training=await _training(session, user),
        targets=day.targets,
        totals=day.totals,
        water_ml=day.water_ml,
        water_goal_ml=day.water_goal_ml,
        weight_kg=await latest_weight(session, user.id),
    )


async def _training(session: SessionDep, user: User) -> WidgetTrainingOut | None:
    """La sesion abierta o, sin ninguna, el dia que toca. Mismo criterio que
    `GET /sessions/current`."""
    meso = await active_mesocycle(session, user.id)
    if meso is None:
        return None
    ts = await open_session(session, user.id)
    if ts is not None and ts.mesocycle_id != meso.id:
        ts = None
    if ts is not None:
        week, day = ts.week_number, ts.day_number
        name: str | None = (await day_names(session, meso.id)).get(day) or ts.day_label
    else:
        nxt = await next_up(session, meso)
        if nxt is None:
            return None
        week, day, name = nxt.week_number, nxt.day_number, nxt.day_name
    return WidgetTrainingOut(
        mesocycle=meso.name,
        total_weeks=meso.total_weeks,
        week_number=week,
        day_number=day,
        day_name=name,
        deload=meso.is_deload_week(week),
        in_progress=ts is not None,
    )
