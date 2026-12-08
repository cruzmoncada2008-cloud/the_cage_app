"""Perfil corporal, peso y plan de nutricion: quien ve y quien toca.

El escenario es el de `test_api_permissions`: el coach A lleva solo al atleta
A. La regla de siempre: el atleta reporta (su cuerpo, su peso), el coach pauta
(la fase y las metas), y lo ajeno es 404.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient

from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

CUERPO = {
    "sex": "m",
    "birthdate": "1996-06-15",
    "heightCm": 180,
    "activityLevel": "activo",
}


def _url(mundo, recurso: str, atleta: str = "atleta_a") -> str:  # noqa: F811
    return f"/api/v1/athletes/{getattr(mundo, atleta)['id']}/{recurso}"


@pytest.mark.asyncio
async def test_el_atleta_llena_su_perfil_y_lo_ve_su_coach(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    vacio = await client.get(_url(mundo, "body"), headers=mundo.aa)
    assert vacio.status_code == 200, vacio.text
    assert vacio.json() is None

    r = await client.put(_url(mundo, "body"), headers=mundo.aa, json=CUERPO)
    assert r.status_code == 200, r.text

    visto = (await client.get(_url(mundo, "body"), headers=mundo.ca)).json()
    assert visto["heightCm"] == 180
    assert visto["activityLevel"] == "activo"


@pytest.mark.asyncio
async def test_el_coach_tambien_puede_llenar_el_perfil(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.put(_url(mundo, "body"), headers=mundo.ca, json=CUERPO)
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
@pytest.mark.parametrize("recurso", ["body", "weights", "nutrition-plan"])
async def test_coach_ajeno_recibe_404(
    client: AsyncClient,
    mundo,  # noqa: F811
    recurso: str,
) -> None:
    r = await client.get(_url(mundo, recurso), headers=mundo.cb)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_otro_atleta_recibe_404_al_escribir_el_cuerpo_ajeno(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.put(_url(mundo, "body"), headers=mundo.ab, json=CUERPO)
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_peso_idempotente_por_client_id(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    """La cola reenvia si se pierde la respuesta: el segundo envio no duplica."""
    peso = {"clientId": str(uuid.uuid4()), "measuredOn": "2026-12-08", "kg": 80.5}

    primero = await client.post(_url(mundo, "weights"), headers=mundo.aa, json=peso)
    assert primero.status_code == 201, primero.text
    segundo = await client.post(_url(mundo, "weights"), headers=mundo.aa, json=peso)
    assert segundo.status_code == 200, segundo.text

    lista = (await client.get(_url(mundo, "weights"), headers=mundo.ca)).json()
    assert lista == [{"measuredOn": "2026-12-08", "kg": 80.5}]


@pytest.mark.asyncio
async def test_los_pesos_salen_del_mas_reciente_al_mas_viejo(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    for dia, kg in (("2026-12-01", 81), ("2026-12-08", 80), ("2026-12-04", 80.7)):
        r = await client.post(
            _url(mundo, "weights"),
            headers=mundo.aa,
            json={"clientId": str(uuid.uuid4()), "measuredOn": dia, "kg": kg},
        )
        assert r.status_code == 201, r.text

    lista = (await client.get(_url(mundo, "weights"), headers=mundo.aa)).json()
    assert [p["measuredOn"] for p in lista] == ["2026-12-08", "2026-12-04", "2026-12-01"]


@pytest.mark.asyncio
async def test_plan_por_defecto_es_mantener(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    plan = (await client.get(_url(mundo, "nutrition-plan"), headers=mundo.aa)).json()
    assert plan["phase"] == "mantener"
    assert plan["restKcal"] is None
    assert plan["trainingProteinG"] is None


@pytest.mark.asyncio
async def test_el_coach_fija_la_fase_y_las_metas(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.put(
        _url(mundo, "nutrition-plan"),
        headers=mundo.ca,
        json={"phase": "definicion", "restKcal": 2200},
    )
    assert r.status_code == 200, r.text

    plan = (await client.get(_url(mundo, "nutrition-plan"), headers=mundo.aa)).json()
    assert plan["phase"] == "definicion"
    assert plan["restKcal"] == 2200
    assert plan["trainingKcal"] is None


@pytest.mark.asyncio
async def test_el_atleta_no_toca_su_plan(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.put(
        _url(mundo, "nutrition-plan"), headers=mundo.aa, json={"phase": "volumen"}
    )
    assert r.status_code == 403
    assert r.json()["detail"] == "Las metas las ajusta tu coach"


@pytest.mark.asyncio
@pytest.mark.parametrize("nacimiento", ["2096-06-15", "1896-06-15", "2024-01-01"])
async def test_fecha_de_nacimiento_imposible_422(
    client: AsyncClient,
    mundo,  # noqa: F811
    nacimiento: str,
) -> None:
    """Un dedazo en el año daria una edad negativa o de 130 años, y de ahi
    metas de calorias negativas."""
    r = await client.put(
        _url(mundo, "body"), headers=mundo.aa, json={**CUERPO, "birthdate": nacimiento}
    )
    assert r.status_code == 422
