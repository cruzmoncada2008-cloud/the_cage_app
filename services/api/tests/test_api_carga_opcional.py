"""Bloque 4: ningun peso inventado.

Los accesorios se pueden crear sin arranque; los básicos exigen carga (kg o
%) en TODAS las semanas del bloque. Sin ningún peso previo -ni arranque, ni
histórico- el motor no corre: la sesión sale en blanco y el atleta escribe el
suyo, sin ceros inventados de por medio.
"""

from __future__ import annotations

import uuid

import pytest
import pytest_asyncio
from httpx import AsyncClient

from tests.test_api_auth import auth, link, login, register


@pytest_asyncio.fixture
async def mundo(client: AsyncClient, admin: dict) -> dict:
    coach_mail, _ = await register(client, admin, "coach")
    atleta_mail, atleta = await register(client, admin, "athlete")
    ca = auth(await login(client, coach_mail))
    await link(client, admin, ca, atleta_mail)

    cat = await client.post(
        "/api/v1/exercises",
        headers=ca,
        json={
            "name": "Curl biceps",
            "muscle": "BICEPS",
            "equipment": "Mancuerna",
            "repLo": 8,
            "repHi": 12,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    return {"ca": ca, "athleteId": atleta["id"], "catalogId": cat.json()["id"]}


def _accesorio(m: dict, **overrides: object) -> dict:
    body = {
        "catalogId": m["catalogId"],
        "repLo": 8,
        "repHi": 12,
        "targetRir": 2,
        "loadIncrementKg": 2.5,
        "startingReps": 10,
        "startingSets": 3,
    }
    body.update(overrides)
    return body


async def _crear_meso(
    client: AsyncClient, m: dict, exercises: list[dict], total_weeks: int = 6
):
    return await client.post(
        "/api/v1/mesocycles",
        headers=m["ca"],
        json={
            "athleteId": m["athleteId"],
            "name": "Bloque",
            "totalWeeks": total_weeks,
            "aggressiveness": "Media",
            "goal": "hipertrofia",
            "exercises": exercises,
        },
    )


async def _sesion(client: AsyncClient, m: dict, meso_id: str, semana: int = 1):
    return await client.post(
        f"/api/v1/mesocycles/{meso_id}/sessions",
        headers=m["ca"],
        json={"weekNumber": semana, "dayNumber": 1, "dayLabel": "Brazo"},
    )


# ── Creacion: básicos exigen cobertura, accesorios son libres ───────────────


@pytest.mark.asyncio
async def test_un_basico_sin_carga_en_todas_las_semanas_es_422(
    client: AsyncClient, mundo: dict
) -> None:
    cat = await client.post(
        "/api/v1/exercises",
        headers=mundo["ca"],
        json={
            "name": "Sentadilla lowbar",
            "muscle": "BASICOS",
            "equipment": "Barra",
            "repLo": 1,
            "repHi": 5,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    r = await _crear_meso(
        client,
        mundo,
        [
            {
                "catalogId": cat.json()["id"],
                "repLo": 1,
                "repHi": 5,
                "targetRir": 2,
                "loadIncrementKg": 2.5,
                "startingReps": 3,
                "startingSets": 3,
                # Cubre 1..5 y deja fuera la 6 a proposito.
                "weeks": [{"weekNumber": w, "loadKg": 100.0} for w in range(1, 6)],
            }
        ],
    )
    assert r.status_code == 422, r.text
    assert "Sentadilla lowbar" in r.text
    assert "6" in r.text


@pytest.mark.asyncio
async def test_un_basico_con_las_seis_semanas_cubiertas_se_crea(
    client: AsyncClient, mundo: dict
) -> None:
    cat = await client.post(
        "/api/v1/exercises",
        headers=mundo["ca"],
        json={
            "name": "Sentadilla lowbar",
            "muscle": "BASICOS",
            "equipment": "Barra",
            "repLo": 1,
            "repHi": 5,
            "targetRir": 2,
            "loadIncrementKg": 2.5,
        },
    )
    r = await _crear_meso(
        client,
        mundo,
        [
            {
                "catalogId": cat.json()["id"],
                "repLo": 1,
                "repHi": 5,
                "targetRir": 2,
                "loadIncrementKg": 2.5,
                "startingReps": 3,
                "startingSets": 3,
                "weeks": [{"weekNumber": w, "loadPercent": 70 + w} for w in range(1, 6)]
                + [{"weekNumber": 6, "loadKg": 60.0}],
            }
        ],
    )
    assert r.status_code == 201, r.text


@pytest.mark.asyncio
async def test_un_accesorio_sin_carga_se_crea_y_la_tabla_sale_en_blanco(
    client: AsyncClient, mundo: dict
) -> None:
    r = await _crear_meso(client, mundo, [_accesorio(mundo)])
    assert r.status_code == 201, r.text
    meso = r.json()
    assert meso["exercises"][0]["startingLoadKg"] is None

    grid = await client.get(f"/api/v1/mesocycles/{meso['id']}/plan", headers=mundo["ca"])
    weeks = grid.json()["rows"][0]["weeks"]
    assert all(w["loadKg"] is None for w in weeks)


# ── Sesiones sin peso ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_primera_sesion_de_accesorio_sin_carga_sale_en_blanco(
    client: AsyncClient, mundo: dict
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()

    r = await _sesion(client, mundo, meso["id"])
    assert r.status_code == 201, r.text
    ex = r.json()["exercises"][0]

    assert ex["plannedLoadKg"] is None
    assert ex["exercise"] is None
    assert "Primera sesión" in ex["why"]
    assert len(ex["sets"]) == 3
    assert all(s["targetWeightKg"] is None for s in ex["sets"])


@pytest.mark.asyncio
async def test_sin_carga_la_sesion_trae_el_rango_de_reps_de_la_semana(
    client: AsyncClient, mundo: dict
) -> None:
    """Sin peso las series no traen reps: el rango es lo que le dice al atleta cuantas tocan."""
    semana2 = {"weekNumber": 2, "repLo": 6, "repHi": 6}
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo, weeks=[semana2])])).json()

    s1 = (await _sesion(client, mundo, meso["id"], semana=1)).json()["exercises"][0]
    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()["exercises"][0]

    assert (s1["repLo"], s1["repHi"]) == (8, 12)
    assert (s2["repLo"], s2["repHi"]) == (6, 6)


@pytest.mark.asyncio
async def test_completar_con_peso_alimenta_la_siguiente_sesion(
    client: AsyncClient, mundo: dict
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    s1 = (await _sesion(client, mundo, meso["id"], semana=1)).json()
    se_id = s1["exercises"][0]["id"]

    await client.post(
        f"/api/v1/sessions/{s1['id']}/sets",
        headers=mundo["ca"],
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": se_id,
                    "index": 0,
                    "weightKg": 40.0,
                    "reps": "10",
                    "done": True,
                }
            ]
        },
    )
    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=mundo["ca"])

    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()
    ex2 = s2["exercises"][0]
    assert ex2["plannedLoadKg"] is not None
    assert ex2["plannedLoadKg"] > 0
    assert ex2["exercise"] is not None


@pytest.mark.asyncio
async def test_si_el_atleta_pone_la_carga_el_motor_no_propone_peso(
    client: AsyncClient, mundo: dict, session
) -> None:
    """Con historico y todo, un bloque donde el atleta pone la carga sale en blanco."""
    from sqlalchemy import update

    from app.models import Mesocycle

    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    await session.execute(
        update(Mesocycle)
        .where(Mesocycle.id == uuid.UUID(meso["id"]))
        .values(athlete_picks_load=True)
    )
    await session.commit()

    s1 = (await _sesion(client, mundo, meso["id"], semana=1)).json()
    se_id = s1["exercises"][0]["id"]
    await client.post(
        f"/api/v1/sessions/{s1['id']}/sets",
        headers=mundo["ca"],
        json={
            "sets": [
                {
                    "clientId": str(uuid.uuid4()),
                    "sessionExerciseId": se_id,
                    "index": 0,
                    "weightKg": 40.0,
                    "reps": "10",
                    "done": True,
                }
            ]
        },
    )
    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=mundo["ca"])

    ex2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()["exercises"][0]
    assert ex2["plannedLoadKg"] is None
    assert "Elige tú el peso" in ex2["why"]
    assert (ex2["repLo"], ex2["repHi"]) == (8, 12)


@pytest.mark.asyncio
async def test_completar_sin_registrar_peso_deja_la_siguiente_en_blanco(
    client: AsyncClient, mundo: dict
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    s1 = (await _sesion(client, mundo, meso["id"], semana=1)).json()

    await client.post(f"/api/v1/sessions/{s1['id']}/complete", headers=mundo["ca"])

    s2 = (await _sesion(client, mundo, meso["id"], semana=2)).json()
    assert s2["exercises"][0]["plannedLoadKg"] is None
    assert "Primera sesión" in s2["exercises"][0]["why"]


@pytest.mark.asyncio
async def test_primera_sesion_de_basico_sin_arranque_usa_la_carga_de_la_semana(
    client: AsyncClient, mundo: dict
) -> None:
    """Asi crea la app todos los basicos: sin `startingLoadKg`, con la carga en
    cada semana. La sesion congelaba esa carga y luego `_render` exigia un
    historico que todavia no existe: la primera sesion respondia 500."""
    cat = await client.post(
        "/api/v1/exercises",
        headers=mundo["ca"],
        json={
            "name": "Banca competicion",
            "muscle": "BASICOS",
            "equipment": "Barra",
            "repLo": 3,
            "repHi": 6,
            "targetRir": 3,
            "loadIncrementKg": 2.5,
        },
    )
    meso = await _crear_meso(
        client,
        mundo,
        [
            {
                "catalogId": cat.json()["id"],
                "repLo": 3,
                "repHi": 6,
                "targetRir": 3,
                "loadIncrementKg": 2.5,
                "startingLoadKg": None,
                "startingReps": 4,
                "startingSets": 4,
                "weeks": [{"weekNumber": w, "loadKg": 100.0} for w in range(1, 7)],
            }
        ],
    )
    assert meso.status_code == 201, meso.text

    r = await _sesion(client, mundo, meso.json()["id"])
    assert r.status_code == 201, r.text
    ex = r.json()["exercises"][0]
    assert ex["plannedLoadKg"] == 100.0
    assert len(ex["sets"]) == 4
    assert ex["sets"][0]["targetWeightKg"] == 100.0


# ── Sets que no se hicieron ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_un_set_saltado_guarda_el_motivo_y_no_cuenta_como_hecho(
    client: AsyncClient, mundo: dict
) -> None:
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    s1 = (await _sesion(client, mundo, meso["id"])).json()
    se_id = s1["exercises"][0]["id"]

    def set_(index: int, **extra: object) -> dict:
        return {
            "clientId": str(uuid.uuid4()),
            "sessionExerciseId": se_id,
            "index": index,
            **extra,
        }

    url = f"/api/v1/sessions/{s1['id']}/sets"
    r = await client.post(
        url, headers=mundo["ca"], json={"sets": [set_(0, skipReason="  Dolor de hombro ")]}
    )
    assert r.status_code == 200, r.text

    # Sin motivo, o hecho y saltado a la vez, no entra.
    for bad in (set_(1, skipReason="   "), set_(1, skipReason="x", done=True)):
        r = await client.post(url, headers=mundo["ca"], json={"sets": [bad]})
        assert r.status_code == 422, r.text

    got = await client.get(f"/api/v1/sessions/{s1['id']}", headers=mundo["ca"])
    first = got.json()["exercises"][0]["sets"][0]
    assert first["skipReason"] == "Dolor de hombro"
    assert first["done"] is False
    assert first["loggedAt"] is not None


@pytest.mark.asyncio
async def test_volver_a_registrar_el_mismo_set_con_otro_client_id_lo_actualiza(
    client: AsyncClient, mundo: dict
) -> None:
    """El telefono genera un clientId por cada cambio: el set es el mismo, la fila tambien."""
    meso = (await _crear_meso(client, mundo, [_accesorio(mundo)])).json()
    s1 = (await _sesion(client, mundo, meso["id"])).json()
    se_id = s1["exercises"][0]["id"]
    url = f"/api/v1/sessions/{s1['id']}/sets"

    for body in ({"skipReason": "Fatiga"}, {"done": False}):
        item = {"clientId": str(uuid.uuid4()), "sessionExerciseId": se_id, "index": 0, **body}
        r = await client.post(url, headers=mundo["ca"], json={"sets": [item]})
        assert r.status_code == 200, r.text

    got = await client.get(f"/api/v1/sessions/{s1['id']}", headers=mundo["ca"])
    assert got.json()["exercises"][0]["sets"][0]["skipReason"] is None
