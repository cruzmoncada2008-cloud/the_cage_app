"""Programa por fases: bloques sin deload final y en cola.

Un bloque en DRAFT es el siguiente del atleta: arranca solo cuando se cierra
el ultimo dia del bloque activo. Con `final_deload` en false, la ultima semana
es trabajo pautado y no un deload.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Mesocycle
from tests.test_api_carga_opcional import _accesorio, _crear_meso, _sesion
from tests.test_api_carga_opcional import mundo as _mundo

#: El mismo atleta con coach y un accesorio que usa el bloque 4.
mundo = _mundo


async def _cerrar_semana(client: AsyncClient, m: dict, meso_id: str, semana: int) -> dict:
    s = (await _sesion(client, m, meso_id, semana=semana)).json()
    await client.post(f"/api/v1/sessions/{s['id']}/complete", headers=m["ca"])
    return s


@pytest.mark.asyncio
async def test_sin_deload_final_la_ultima_semana_es_normal(
    client: AsyncClient,
    mundo: dict,
    session: AsyncSession,
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    await session.execute(
        update(Mesocycle)
        .where(Mesocycle.id == uuid.UUID(meso["id"]))
        .values(final_deload=False)
    )
    await session.commit()

    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()
    assert s2["isDeload"] is False
    grid = (
        await client.get(f"/api/v1/mesocycles/{meso['id']}/plan", headers=mundo["ca"])
    ).json()
    assert [c["isDeload"] for c in grid["rows"][0]["weeks"]] == [False, False]
    detalle = (await client.get(f"/api/v1/mesocycles/{meso['id']}", headers=mundo["ca"])).json()
    assert detalle["finalDeload"] is False


@pytest.mark.asyncio
async def test_deload_a_mitad_de_bloque(
    client: AsyncClient,
    mundo: dict,
    session: AsyncSession,
) -> None:
    """La semana `deload_week` es deload en la sesion, el plan y el detalle."""
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=3)).json()
    await session.execute(
        update(Mesocycle)
        .where(Mesocycle.id == uuid.UUID(meso["id"]))
        .values(final_deload=False, deload_week=2)
    )
    await session.commit()

    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()
    assert s2["isDeload"] is True
    s3 = (await _sesion(client, mundo, meso["id"], semana=3)).json()
    assert s3["isDeload"] is False
    grid = (
        await client.get(f"/api/v1/mesocycles/{meso['id']}/plan", headers=mundo["ca"])
    ).json()
    assert [c["isDeload"] for c in grid["rows"][0]["weeks"]] == [False, True, False]
    detalle = (await client.get(f"/api/v1/mesocycles/{meso['id']}", headers=mundo["ca"])).json()
    assert detalle["deloadWeek"] == 2


@pytest.mark.asyncio
async def test_por_defecto_la_ultima_semana_sigue_siendo_deload(

    client: AsyncClient,
    mundo: dict,
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()
    assert s2["isDeload"] is True


@pytest.mark.asyncio
async def test_al_cerrar_el_bloque_arranca_el_siguiente_en_cola(
    client: AsyncClient,
    mundo: dict,
    session: AsyncSession,
) -> None:
    actual = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    siguiente = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    despues = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    await session.execute(
        update(Mesocycle)
        .where(Mesocycle.id.in_([uuid.UUID(siguiente["id"]), uuid.UUID(despues["id"])]))
        .values(status="draft")
    )
    await session.commit()

    async def estados() -> dict[str, str]:
        session.expire_all()
        rows = await session.execute(select(Mesocycle.id, Mesocycle.status))
        return {str(i): s for i, s in rows.all()}

    await _cerrar_semana(client, mundo, actual["id"], 1)
    assert (await estados())[actual["id"]] == "active"  # queda la semana 2

    await _cerrar_semana(client, mundo, actual["id"], 2)
    e = await estados()
    assert e[actual["id"]] == "completed"
    assert e[siguiente["id"]] == "active"
    assert e[despues["id"]] == "draft"  # solo arranca uno: el mas antiguo


@pytest.mark.asyncio
async def test_sin_cola_el_bloque_terminado_sigue_activo(
    client: AsyncClient,
    mundo: dict,
    session: AsyncSession,
) -> None:
    """Asi el atleta sigue viendo "bloque terminado" y no "sin bloque"."""
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)], total_weeks=2)).json()
    await _cerrar_semana(client, mundo, meso["id"], 1)
    await _cerrar_semana(client, mundo, meso["id"], 2)
    estado = await session.scalar(
        select(Mesocycle.status).where(Mesocycle.id == uuid.UUID(meso["id"]))
    )
    assert estado == "active"
