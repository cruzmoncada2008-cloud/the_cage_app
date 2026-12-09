"""Agua, actividades, ayuno, ritmo semanal y tendencias.

Igual que las comidas: lo escribe el atleta (también sin señal, por la cola),
es idempotente por `clientId` y un reenvío nunca recibe un 4xx por algo que
cambió en el servidor después.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient

from app.domain.activities import ACTIVITIES, activity_kcal
from tests.test_api_foods import ARROZ
from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

DIA = "2026-12-08"


def _url(mundo, recurso: str) -> str:  # noqa: F811
    return f"/api/v1/athletes/{mundo.atleta_a['id']}/{recurso}"


async def _perfil(client: AsyncClient, mundo, kg: float = 80) -> None:  # noqa: F811
    body = {"sex": "m", "birthdate": "1996-06-15", "heightCm": 180, "activityLevel": "activo"}
    assert (
        await client.put(_url(mundo, "body"), headers=mundo.aa, json=body)
    ).status_code == 200
    peso = {"clientId": str(uuid.uuid4()), "measuredOn": DIA, "kg": kg}
    assert (
        await client.post(_url(mundo, "weights"), headers=mundo.aa, json=peso)
    ).status_code == 201


async def _dia(client: AsyncClient, mundo, headers: dict) -> dict:  # noqa: F811
    r = await client.get(
        _url(mundo, "nutrition/days"), headers=headers, params={"from": DIA, "to": DIA}
    )
    assert r.status_code == 200, r.text
    return r.json()[0]


# ── Agua ─────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_agua_suma_en_el_dia_y_tiene_meta(client: AsyncClient, mundo) -> None:  # noqa: F811
    await _perfil(client, mundo)
    for ml in (250, 500):
        r = await client.post(
            _url(mundo, "water"),
            headers=mundo.aa,
            json={"clientId": str(uuid.uuid4()), "day": DIA, "ml": ml},
        )
        assert r.status_code == 200, r.text
    dia = await _dia(client, mundo, mundo.ca)
    assert dia["waterMl"] == 750
    assert dia["waterGoalMl"] == 2800
    assert [w["ml"] for w in dia["water"]] == [250, 500]


@pytest.mark.asyncio
async def test_agua_idempotente_y_borrar_dos_veces_204(client: AsyncClient, mundo) -> None:  # noqa: F811
    vaso = {"clientId": str(uuid.uuid4()), "day": DIA, "ml": 250}
    for _ in range(2):
        assert (
            await client.post(_url(mundo, "water"), headers=mundo.aa, json=vaso)
        ).status_code == 200
    assert (await _dia(client, mundo, mundo.aa))["waterMl"] == 250
    url = _url(mundo, f"water/{vaso['clientId']}")
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    assert (await _dia(client, mundo, mundo.aa))["waterMl"] == 0


@pytest.mark.asyncio
async def test_el_coach_no_apunta_agua(client: AsyncClient, mundo) -> None:  # noqa: F811
    vaso = {"clientId": str(uuid.uuid4()), "day": DIA, "ml": 250}
    assert (
        await client.post(_url(mundo, "water"), headers=mundo.ca, json=vaso)
    ).status_code == 403
    assert (
        await client.post(_url(mundo, "water"), headers=mundo.cb, json=vaso)
    ).status_code == 404


# ── Actividades ──────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_catalogo_de_actividades(client: AsyncClient, mundo) -> None:  # noqa: F811
    r = await client.get("/api/v1/activities", headers=mundo.aa)
    assert r.status_code == 200
    codes = {a["code"] for a in r.json()}
    assert codes == set(ACTIVITIES)


@pytest.mark.asyncio
async def test_actividad_suma_a_la_meta_del_dia(client: AsyncClient, mundo) -> None:  # noqa: F811
    await _perfil(client, mundo)
    antes = (await _dia(client, mundo, mundo.aa))["targets"]["kcal"]
    r = await client.post(
        _url(mundo, "activities"),
        headers=mundo.aa,
        json={"clientId": str(uuid.uuid4()), "day": DIA, "activity": "correr_8", "minutes": 30},
    )
    assert r.status_code == 200, r.text
    assert r.json()["kcal"] == 332
    assert r.json()["name"] == ACTIVITIES["correr_8"].name

    dia = await _dia(client, mundo, mundo.ca)
    assert dia["activityKcal"] == 332
    assert dia["targets"]["kcal"] == antes + 332
    assert [a["activity"] for a in dia["activities"]] == ["correr_8"]


@pytest.mark.asyncio
async def test_actividad_sin_peso_usa_75_kg(client: AsyncClient, mundo) -> None:  # noqa: F811
    """Sin peso apuntado no hay que rechazar la actividad (la cola la perdería)."""
    r = await client.post(
        _url(mundo, "activities"),
        headers=mundo.aa,
        json={"clientId": str(uuid.uuid4()), "day": DIA, "activity": "caminar", "minutes": 60},
    )
    assert r.status_code == 200, r.text
    assert r.json()["kcal"] == activity_kcal(ACTIVITIES["caminar"].met, 75, 60)


@pytest.mark.asyncio
async def test_actividad_desconocida_422(client: AsyncClient, mundo) -> None:  # noqa: F811
    r = await client.post(
        _url(mundo, "activities"),
        headers=mundo.aa,
        json={
            "clientId": str(uuid.uuid4()),
            "day": DIA,
            "activity": "paracaidismo",
            "minutes": 30,
        },
    )
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_borrar_actividad_la_saca_del_dia(client: AsyncClient, mundo) -> None:  # noqa: F811
    act = {"clientId": str(uuid.uuid4()), "day": DIA, "activity": "futbol", "minutes": 60}
    await client.post(_url(mundo, "activities"), headers=mundo.aa, json=act)
    url = _url(mundo, f"activities/{act['clientId']}")
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    assert (await client.delete(url, headers=mundo.aa)).status_code == 204
    assert (await _dia(client, mundo, mundo.aa))["activityKcal"] == 0


# ── Ritmo semanal ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_ritmo_semanal_del_coach_cambia_la_meta(client: AsyncClient, mundo) -> None:  # noqa: F811
    await _perfil(client, mundo)
    plan = {"phase": "definicion", "weeklyRateKg": -0.5, "targetWeightKg": 75}
    r = await client.put(_url(mundo, "nutrition-plan"), headers=mundo.ca, json=plan)
    assert r.status_code == 200, r.text
    assert r.json()["targetWeightKg"] == 75
    # 3165 de descanso - 550 por el ritmo (no los -500 de la fase).
    assert (await _dia(client, mundo, mundo.aa))["targets"]["kcal"] == 2615


@pytest.mark.asyncio
async def test_ritmo_fuera_de_rango_422(client: AsyncClient, mundo) -> None:  # noqa: F811
    r = await client.put(
        _url(mundo, "nutrition-plan"),
        headers=mundo.ca,
        json={"phase": "mantener", "weeklyRateKg": -2},
    )
    assert r.status_code == 422


# ── Ayuno ────────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_ayuno_empieza_y_termina_con_el_mismo_client_id(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    cid = str(uuid.uuid4())
    inicio = {"clientId": cid, "startedAt": "2026-12-08T20:00:00Z", "goalHours": 16}
    assert (
        await client.post(_url(mundo, "fasting"), headers=mundo.aa, json=inicio)
    ).status_code == 200

    lista = (await client.get(_url(mundo, "fasting"), headers=mundo.ca)).json()
    assert lista[0]["endedAt"] is None

    fin = {**inicio, "endedAt": "2026-12-09T12:30:00Z"}
    assert (
        await client.post(_url(mundo, "fasting"), headers=mundo.aa, json=fin)
    ).status_code == 200
    lista = (await client.get(_url(mundo, "fasting"), headers=mundo.aa)).json()
    assert len(lista) == 1
    assert lista[0]["endedAt"].startswith("2026-12-09T12:30")


@pytest.mark.asyncio
async def test_ayuno_que_termina_antes_de_empezar_422(client: AsyncClient, mundo) -> None:  # noqa: F811
    malo = {
        "clientId": str(uuid.uuid4()),
        "startedAt": "2026-12-08T20:00:00Z",
        "endedAt": "2026-12-08T19:00:00Z",
        "goalHours": 16,
    }
    assert (
        await client.post(_url(mundo, "fasting"), headers=mundo.aa, json=malo)
    ).status_code == 422


# ── Tendencia ────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_tendencia_promedia_por_semana_los_dias_con_comida(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    r = await client.post("/api/v1/foods", headers=mundo.ca, json=ARROZ)
    arroz = r.json()["id"]
    # Lunes 7 y martes 8 de diciembre: 100 g (130 kcal) y 300 g (390 kcal).
    for dia, g in (("2026-12-07", 100), ("2026-12-08", 300)):
        comida = {
            "clientId": str(uuid.uuid4()),
            "eatenOn": dia,
            "meal": "almuerzo",
            "foodId": arroz,
            "grams": g,
        }
        assert (
            await client.post(_url(mundo, "meals"), headers=mundo.aa, json=comida)
        ).status_code == 200

    r = await client.get(
        _url(mundo, "nutrition/trend"),
        headers=mundo.ca,
        params={"to": "2026-12-08", "weeks": 2},
    )
    assert r.status_code == 200, r.text
    semanas = r.json()
    assert [s["weekStart"] for s in semanas] == ["2026-11-30", "2026-12-07"]
    assert semanas[0]["daysLogged"] == 0
    assert semanas[1] == {
        "weekStart": "2026-12-07",
        "daysLogged": 2,
        "avgKcal": 260.0,
        "avgProteinG": 5.4,
    }


# ── Micronutrientes ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_el_dia_suma_micronutrientes_de_las_comidas_con_dato(
    client: AsyncClient,
    mundo,  # noqa: F811
    session,
) -> None:
    from app.models import Food

    con = Food(
        name="Frijol de prueba",
        name_norm=f"frijol {uuid.uuid4()}",
        source="custom",
        kcal=127,
        protein_g=8.7,
        carbs_g=22.8,
        fat_g=0.5,
        portions=[],
        fiber_g=7.4,
        calcium_mg=28,
        iron_mg=2.94,
        vitamin_c_mg=1,
        sodium_mg=2,
    )
    sin = Food(
        name="Arroz de prueba",
        name_norm=f"arroz {uuid.uuid4()}",
        source="custom",
        kcal=130,
        protein_g=2.7,
        carbs_g=28,
        fat_g=0.3,
        portions=[],
    )
    session.add_all([con, sin])
    await session.commit()
    for food, g in ((con, 200), (sin, 150)):
        comida = {
            "clientId": str(uuid.uuid4()),
            "eatenOn": DIA,
            "meal": "cena",
            "foodId": str(food.id),
            "grams": g,
        }
        r = await client.post(_url(mundo, "meals"), headers=mundo.aa, json=comida)
        assert r.status_code == 200, r.text

    dia = await _dia(client, mundo, mundo.ca)
    assert dia["micros"] == {
        "fiberG": 14.8,
        "calciumMg": 56.0,
        "ironMg": 5.9,
        "vitaminCMg": 2.0,
        "sodiumMg": 4.0,
        "mealsWithData": 1,
    }
