"""El diario de comidas y los dias con sus metas.

Lo que mas se prueba aqui es que **una comida nunca se pierde**: la cola del
movil descarta cualquier 4xx que no sea 401/402, asi que una comida valida en
el telefono no puede recibir un 4xx por algo que cambio despues en el
servidor (un alimento borrado, un reenvio, un borrado repetido).
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient

from app.domain.nutrition import ActivityLevel, Body, Phase, Sex, daily_targets
from tests.test_api_foods import ARROZ
from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

DIA = "2026-12-08"


def _url(mundo, recurso: str) -> str:  # noqa: F811
    return f"/api/v1/athletes/{mundo.atleta_a['id']}/{recurso}"


async def _arroz(client: AsyncClient, mundo) -> str:  # noqa: F811
    r = await client.post("/api/v1/foods", headers=mundo.ca, json=ARROZ)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _comida(food_id: str, grams: float = 180, client_id: str | None = None) -> dict:
    return {
        "clientId": client_id or str(uuid.uuid4()),
        "eatenOn": DIA,
        "meal": "almuerzo",
        "foodId": food_id,
        "grams": grams,
    }


async def _dia(client: AsyncClient, mundo, headers: dict, dia: str = DIA) -> dict:  # noqa: F811
    r = await client.get(
        _url(mundo, "nutrition/days"), headers=headers, params={"from": dia, "to": dia}
    )
    assert r.status_code == 200, r.text
    (unico,) = r.json()
    return unico


async def _perfil(client: AsyncClient, mundo) -> None:  # noqa: F811
    r = await client.put(
        _url(mundo, "body"),
        headers=mundo.aa,
        json={
            "sex": "m",
            "birthdate": "1996-06-15",
            "heightCm": 180,
            "activityLevel": "activo",
        },
    )
    assert r.status_code == 200, r.text
    r = await client.post(
        _url(mundo, "weights"),
        headers=mundo.aa,
        json={"clientId": str(uuid.uuid4()), "measuredOn": DIA, "kg": 80},
    )
    assert r.status_code == 201, r.text


async def _set_hecho(client: AsyncClient, mundo, logged_at: str) -> None:  # noqa: F811
    s = await client.post(
        f"/api/v1/mesocycles/{mundo.meso['id']}/sessions",
        headers=mundo.ca,
        json={"weekNumber": 1, "dayNumber": 1, "dayLabel": "Push A"},
    )
    assert s.status_code == 201, s.text
    sesion = s.json()
    r = await client.post(
        f"/api/v1/sessions/{sesion['id']}/sets",
        headers=mundo.aa,
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": sesion["exercises"][0]["id"],
                    "index": 0,
                    "weightKg": 60.0,
                    "reps": "8",
                    "done": True,
                    "loggedAt": logged_at,
                }
            ]
        },
    )
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_dia_con_totales_y_metas(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    await _perfil(client, mundo)
    arroz = await _arroz(client, mundo)
    for grams in (180, 100):
        r = await client.post(
            _url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz, grams)
        )
        assert r.status_code == 200, r.text

    dia = await _dia(client, mundo, mundo.aa)
    assert len(dia["meals"]) == 2
    assert dia["totals"]["kcal"] == 364  # 130 x 2.8
    assert dia["totals"]["proteinG"] == pytest.approx(7.6, abs=0.05)
    assert dia["trainingDay"] is False

    # 30 años cumplidos el 8 de diciembre de 2026.
    esperado = daily_targets(
        Body(Sex.M, 30, 180, 80, ActivityLevel.ACTIVO), Phase.MANTENER, False
    )
    assert dia["targets"]["kcal"] == esperado.kcal
    assert dia["targets"]["proteinG"] == esperado.protein_g


@pytest.mark.asyncio
async def test_sin_perfil_targets_null(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    await client.post(_url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz))

    dia = await _dia(client, mundo, mundo.aa)
    assert dia["targets"] is None
    assert dia["totals"]["kcal"] == 234


@pytest.mark.asyncio
async def test_el_override_del_coach_manda(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    await _perfil(client, mundo)
    r = await client.put(
        _url(mundo, "nutrition-plan"),
        headers=mundo.ca,
        json={"phase": "mantener", "restKcal": 2500},
    )
    assert r.status_code == 200, r.text

    dia = await _dia(client, mundo, mundo.aa)
    assert dia["targets"]["kcal"] == 2500


@pytest.mark.asyncio
async def test_comida_de_alimento_borrado_se_guarda(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    """El atleta la registro sin señal; el coach borro el alimento antes de
    que la cola la subiera. Se guarda igual: si no, se perderia."""
    arroz = await _arroz(client, mundo)
    assert (await client.delete(f"/api/v1/foods/{arroz}", headers=mundo.ca)).status_code == 204

    r = await client.post(_url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz))
    assert r.status_code == 200, r.text
    assert r.json()["kcal"] == 234


@pytest.mark.asyncio
async def test_client_id_repetido_no_duplica(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    cid = str(uuid.uuid4())

    r1 = await client.post(
        _url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz, 180, cid)
    )
    assert r1.status_code == 200, r1.text
    r2 = await client.post(
        _url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz, 100, cid)
    )
    assert r2.status_code == 200, r2.text

    dia = await _dia(client, mundo, mundo.aa)
    assert len(dia["meals"]) == 1
    assert dia["meals"][0]["grams"] == 100


@pytest.mark.asyncio
async def test_borrar_una_comida_y_borrar_lo_inexistente_dan_204(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    comida = _comida(arroz)
    await client.post(_url(mundo, "meals"), headers=mundo.aa, json=comida)

    url = _url(mundo, f"meals/{comida['clientId']}")
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    nunca = _url(mundo, f"meals/{uuid.uuid4()}")
    assert (await client.delete(nunca, headers=mundo.aa)).status_code == 204

    assert (await _dia(client, mundo, mundo.aa))["meals"] == []


@pytest.mark.asyncio
async def test_editar_alimento_no_cambia_comidas_pasadas(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    await client.post(_url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz))

    r = await client.put(
        f"/api/v1/foods/{arroz}", headers=mundo.ca, json={**ARROZ, "kcal": 200}
    )
    assert r.status_code == 200, r.text

    assert (await _dia(client, mundo, mundo.aa))["totals"]["kcal"] == 234


@pytest.mark.asyncio
async def test_set_23_30_managua_es_entreno_de_ese_dia(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    """23:30 en Managua del 8 son las 05:30 UTC del 9."""
    await _set_hecho(client, mundo, "2026-12-09T05:30:00Z")

    r = await client.get(
        _url(mundo, "nutrition/days"),
        headers=mundo.aa,
        params={"from": "2026-12-08", "to": "2026-12-09"},
    )
    dias = {d["day"]: d["trainingDay"] for d in r.json()}
    assert dias == {"2026-12-08": True, "2026-12-09": False}


@pytest.mark.asyncio
async def test_sesion_abierta_sin_sets_no_es_entreno(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.post(
        f"/api/v1/mesocycles/{mundo.meso['id']}/sessions",
        headers=mundo.ca,
        json={"weekNumber": 1, "dayNumber": 1, "dayLabel": "Push A"},
    )
    assert r.status_code == 201, r.text

    from datetime import date

    hoy = date.today().isoformat()
    assert (await _dia(client, mundo, mundo.aa, hoy))["trainingDay"] is False


@pytest.mark.asyncio
async def test_coach_ve_el_diario_y_no_registra(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    await client.post(_url(mundo, "meals"), headers=mundo.aa, json=_comida(arroz))

    assert len((await _dia(client, mundo, mundo.ca))["meals"]) == 1

    r = await client.post(_url(mundo, "meals"), headers=mundo.ca, json=_comida(arroz))
    assert r.status_code == 403
    assert r.json()["detail"] == "Las comidas las registra el atleta"


@pytest.mark.asyncio
async def test_coach_ajeno_y_otro_atleta_404(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    arroz = await _arroz(client, mundo)
    r = await client.get(
        _url(mundo, "nutrition/days"), headers=mundo.cb, params={"from": DIA, "to": DIA}
    )
    assert r.status_code == 404
    r = await client.post(_url(mundo, "meals"), headers=mundo.ab, json=_comida(arroz))
    assert r.status_code == 404


@pytest.mark.asyncio
async def test_rango_mayor_a_31_dias_422(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.get(
        _url(mundo, "nutrition/days"),
        headers=mundo.aa,
        params={"from": "2026-11-01", "to": "2026-12-08"},
    )
    assert r.status_code == 422
