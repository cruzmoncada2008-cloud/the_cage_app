"""El catalogo de alimentos del gym.

Uno solo para todos. Lo leen todos (el movil guarda una copia para buscar sin
señal); lo amplian los coaches. Las filas del INCAP son datos de una tabla
publicada: solo se les pueden agregar porciones caseras, no cambiar valores.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient

from app.models import Food
from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

URL = "/api/v1/foods"

ARROZ = {
    "name": "Arroz blanco cocido",
    "kcal": 130,
    "proteinG": 2.7,
    "carbsG": 28,
    "fatG": 0.3,
    "portions": [{"label": "1 taza", "grams": 180}],
}


async def _crear(client: AsyncClient, headers: dict, **cambios) -> dict:
    r = await client.post(URL, headers=headers, json={**ARROZ, **cambios})
    assert r.status_code == 201, r.text
    return r.json()


async def _incap(client: AsyncClient) -> str:
    """Una fila del INCAP, escrita directo en la base como lo hara la semilla."""
    from app.db.session import get_session
    from app.main import app

    # La base del cliente se comparte entre tests y se confirma de verdad:
    # el codigo tiene que ser unico en cada llamada.
    sesiones = app.dependency_overrides[get_session]()
    s = await anext(sesiones)
    food = Food(
        name="Frijol rojo cocido",
        name_norm="frijol rojo cocido",
        source="incap",
        source_code=uuid.uuid4().hex[:12],
        kcal=127,
        protein_g=8.7,
        carbs_g=22.8,
        fat_g=0.5,
        portions=[],
    )
    s.add(food)
    await s.commit()
    await sesiones.aclose()
    return str(food.id)


@pytest.mark.asyncio
async def test_el_atleta_lee_pero_no_crea(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    await _crear(client, mundo.ca)

    lista = await client.get(URL, headers=mundo.aa)
    assert lista.status_code == 200, lista.text
    assert "Arroz blanco cocido" in [f["name"] for f in lista.json()["foods"]]

    r = await client.post(URL, headers=mundo.aa, json=ARROZ)
    assert r.status_code == 403


@pytest.mark.asyncio
async def test_name_norm_se_calcula(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    food = await _crear(client, mundo.ca, name="Plátano Maduro")
    assert food["nameNorm"] == "platano maduro"
    assert food["source"] == "custom"


@pytest.mark.asyncio
async def test_since_trae_solo_lo_nuevo_y_los_borrados(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    viejo = await _crear(client, mundo.ca, name="Viejo")
    borrado = await _crear(client, mundo.ca, name="Se borra")

    primera = (await client.get(URL, headers=mundo.aa)).json()
    # El servidor devuelve su hora con margen hacia atras (ver foods.py), asi
    # que nunca es posterior a "ahora".
    assert datetime.fromisoformat(primera["serverTime"]) <= datetime.now(UTC)

    corte = datetime.now(UTC) + timedelta(milliseconds=50)
    while datetime.now(UTC) < corte:
        pass
    since = datetime.now(UTC).isoformat()

    nuevo = await _crear(client, mundo.ca, name="Nuevo")
    r = await client.delete(f"{URL}/{borrado['id']}", headers=mundo.ca)
    assert r.status_code == 204

    cambios = (await client.get(URL, headers=mundo.aa, params={"since": since})).json()
    por_id = {f["id"]: f for f in cambios["foods"]}
    assert viejo["id"] not in por_id
    assert por_id[nuevo["id"]]["deleted"] is False
    assert por_id[borrado["id"]]["deleted"] is True

    # Sin `since` (copia completa) los borrados no vienen.
    todo = (await client.get(URL, headers=mundo.aa)).json()
    assert borrado["id"] not in {f["id"] for f in todo["foods"]}


@pytest.mark.asyncio
async def test_el_coach_edita_un_custom(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    food = await _crear(client, mundo.ca)
    r = await client.put(f"{URL}/{food['id']}", headers=mundo.cb, json={**ARROZ, "kcal": 135})
    assert r.status_code == 200, r.text
    assert r.json()["kcal"] == 135


@pytest.mark.asyncio
async def test_incap_solo_acepta_porciones(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    food_id = await _incap(client)
    actual = {
        "name": "Frijol rojo cocido",
        "kcal": 127,
        "proteinG": 8.7,
        "carbsG": 22.8,
        "fatG": 0.5,
    }

    porciones = {**actual, "portions": [{"label": "1 taza", "grams": 170}]}
    r = await client.put(f"{URL}/{food_id}", headers=mundo.ca, json=porciones)
    assert r.status_code == 200, r.text
    assert r.json()["portions"] == [{"label": "1 taza", "grams": 170}]

    r = await client.put(f"{URL}/{food_id}", headers=mundo.ca, json={**porciones, "kcal": 200})
    assert r.status_code == 403
    assert r.json()["detail"] == "Los alimentos del INCAP no se editan, solo sus porciones"


@pytest.mark.asyncio
async def test_borrar_incap_403_y_lo_inexistente_404(
    client: AsyncClient,
    mundo,  # noqa: F811
) -> None:
    food_id = await _incap(client)
    assert (await client.delete(f"{URL}/{food_id}", headers=mundo.ca)).status_code == 403
    falso = "00000000-0000-0000-0000-000000000000"
    assert (await client.delete(f"{URL}/{falso}", headers=mundo.ca)).status_code == 404
