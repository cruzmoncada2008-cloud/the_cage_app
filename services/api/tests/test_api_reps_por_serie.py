"""Reps distintas por serie ("2x6 + 1x8 + 1x10").

Antes solo habia un rango por semana: el atleta veia 6-10 en las cuatro series
de las dominadas aunque el coach habia pautado 6, 6, 8 y 10.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from httpx import AsyncClient

from tests.test_api_carga_opcional import _accesorio, _crear_meso, _sesion, mundo  # noqa: F401

ESQUEMA = [[6, 6], [6, 6], [8, 8], [10, 10]]


def _migracion():
    path = next(Path(__file__).parents[1].glob("migrations/versions/*_reps_por_serie.py"))
    spec = importlib.util.spec_from_file_location("reps_por_serie", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_la_migracion_lee_el_esquema_de_la_nota() -> None:
    parse = _migracion().parse_note
    assert parse("2x6+ 1x8 + 1x10") == {None: ESQUEMA}
    assert parse("RIR 0-1. Series×reps — Todas las semanas: 1×6-8 + 1×8-10.") == {
        None: [[6, 8], [8, 10]]
    }
    assert parse("S1: 3×8 + 1×10 · S2: 4×8") == {1: [[8, 8]] * 3 + [[10, 10]]}
    # Drop set: "+10+10" son las bajadas de la ultima serie, no series de 1 rep.
    assert parse("S1: 2×10-12 + 1×10+10+10 · S4: 3×10-12 + 1×10+10+10.") == {
        1: [[10, 12], [10, 12], [10, 10]],
        4: [[10, 12]] * 3 + [[10, 10]],
    }
    # Un solo termino ya lo cuentan sets y rango; a medias, mejor no tocarlo.
    assert parse("Series×reps — S1: 3×8-10 · S2: 4×8-10") == {}
    assert parse("1x10 + 1xAMRAP") == {}
    assert parse(None) == {}


async def _pautar(client: AsyncClient, m: dict, meso: dict, **body: object):
    ex_id = meso["exercises"][0]["id"]
    return await client.put(
        f"/api/v1/mesocycles/{meso['id']}/exercises/{ex_id}/prescription",
        headers=m["ca"],
        json={"weekNumber": None, "restSeconds": 150, **body},
    )


@pytest.mark.asyncio
async def test_sin_peso_cada_serie_lleva_su_rango(client: AsyncClient, mundo: dict) -> None:  # noqa: F811
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    r = await _pautar(client, mundo, meso, setReps=ESQUEMA)
    assert r.status_code == 200, r.text
    assert r.json()["sets"] == 4
    assert (r.json()["repLo"], r.json()["repHi"]) == (6, 10)

    ex = (await _sesion(client, mundo, meso["id"])).json()["exercises"][0]
    assert [(s["repLo"], s["repHi"]) for s in ex["sets"]] == [(6, 6), (6, 6), (8, 8), (10, 10)]
    # Un accesorio no lleva top set ni back-offs: solo el rango de cada serie.
    assert [s["backoff"] for s in ex["sets"]] == [False] * 4

    grid = (
        await client.get(f"/api/v1/mesocycles/{meso['id']}/plan", headers=mundo["ca"])
    ).json()
    semana1 = grid["rows"][0]["weeks"][0]
    assert semana1["sets"] == 4
    assert semana1["setReps"] == ESQUEMA


@pytest.mark.asyncio
async def test_con_peso_la_serie_de_mas_reps_baja_un_escalon(
    client: AsyncClient,
    mundo: dict,  # noqa: F811
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo, startingLoadKg=20)])).json()
    await _pautar(client, mundo, meso, setReps=ESQUEMA)

    ex = (await _sesion(client, mundo, meso["id"])).json()["exercises"][0]
    top = ex["sets"][0]["targetWeightKg"]
    assert [s["targetReps"] for s in ex["sets"]] == [6, 6, 8, 10]
    assert [s["targetWeightKg"] for s in ex["sets"]] == [top, top, top - 2.5, top - 5]


@pytest.mark.asyncio
async def test_una_semana_puede_quitar_el_esquema_de_la_base(
    client: AsyncClient,
    mundo: dict,  # noqa: F811
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    await _pautar(client, mundo, meso, setReps=ESQUEMA)
    await _pautar(client, mundo, meso, weekNumber=2, sets=3, repLo=8, repHi=12, setReps=[])

    weeks = (
        await client.get(f"/api/v1/mesocycles/{meso['id']}/plan", headers=mundo["ca"])
    ).json()["rows"][0]["weeks"]
    assert weeks[0]["setReps"] == ESQUEMA
    assert weeks[1]["setReps"] is None
    assert (weeks[1]["sets"], weeks[1]["repLo"], weeks[1]["repHi"]) == (3, 8, 12)


@pytest.mark.asyncio
async def test_rechaza_una_serie_con_el_tope_bajo_el_suelo(
    client: AsyncClient,
    mundo: dict,  # noqa: F811
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    r = await _pautar(client, mundo, meso, setReps=[[8, 6]])
    assert r.status_code == 422


def test_en_un_basico_las_series_de_mas_reps_son_back_offs() -> None:
    from app.api.v1.sessions import _scheme_range

    esquema = [(3, 3), (6, 6), (6, 6), (6, 6)]
    assert [_scheme_range(esquema, i, basico=True)["backoff"] for i in range(4)] == [
        False,
        True,
        True,
        True,
    ]
    assert not any(_scheme_range(esquema, i)["backoff"] for i in range(4))
