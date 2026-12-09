"""Open Food Facts y recetas.

Open Food Facts no se llama de verdad en los tests: se reemplaza la función
que hace la petición (`app.services.off._fetch_json`) por respuestas fijas.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from app.services import off
from tests.test_api_foods import ARROZ
from tests.test_api_permissions import mundo  # noqa: F401  (fixture)

URL = "/api/v1/foods"

GALLETA = {
    "code": "7441029500321",
    "product_name": "Galletas de avena",
    "brands": "Pozuelo",
    "serving_quantity": 30,
    "nutriments": {
        "energy-kcal_100g": 452,
        "proteins_100g": 7.1,
        "carbohydrates_100g": 68.2,
        "fat_100g": 16.4,
    },
}
SIN_KCAL = {"code": "1", "product_name": "Sin datos", "nutriments": {}}


@pytest.fixture
def off_falso(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Respuestas fijas de Open Food Facts; devuelve las URLs pedidas."""
    pedidas: list[str] = []

    def fake(url: str) -> dict:
        pedidas.append(url)
        if "/product/" in url:
            if GALLETA["code"] in url:
                return {"status": 1, "product": GALLETA}
            if "7445072001167" in url:
                # Existe, pero nadie le cargó la tabla nutricional.
                return {
                    "status": 1,
                    "product": {"code": "7445072001167", "product_name": "Bic uva"},
                }
            return {"status": 0}
        # El buscador nuevo trae la marca como etiquetas.
        return {"hits": [{**GALLETA, "brands": ["xx:pozuelo"]}, SIN_KCAL]}

    monkeypatch.setattr(off, "_fetch_json", fake)
    return pedidas


@pytest.mark.asyncio
async def test_buscar_en_open_food_facts(client: AsyncClient, mundo, off_falso) -> None:  # noqa: F811
    r = await client.get(f"{URL}/off", headers=mundo.aa, params={"q": "galletas avena"})
    assert r.status_code == 200, r.text
    # El que no trae kcal no sirve para apuntar: no se ofrece.
    assert r.json() == [
        {
            "code": "7441029500321",
            "name": "Galletas de avena (Pozuelo)",
            "kcal": 452,
            "proteinG": 7.1,
            "carbsG": 68.2,
            "fatG": 16.4,
        }
    ]
    assert "galletas%20avena" in off_falso[0] or "galletas+avena" in off_falso[0]


@pytest.mark.asyncio
async def test_importar_un_producto_lo_agrega_al_catalogo(
    client: AsyncClient,
    mundo,  # noqa: F811
    off_falso,
) -> None:
    r = await client.post(f"{URL}/off/{GALLETA['code']}", headers=mundo.aa)
    assert r.status_code == 200, r.text
    food = r.json()
    assert food["source"] == "off"
    # El código viaja al móvil: así encuentra el producto escaneado sin señal.
    assert food["sourceCode"] == GALLETA["code"]
    assert food["name"] == "Galletas de avena (Pozuelo)"
    assert food["kcal"] == 452
    assert food["portions"] == [{"label": "1 porción", "grams": 30}]

    # Importarlo otra vez devuelve el mismo, no un duplicado.
    otra = await client.post(f"{URL}/off/{GALLETA['code']}", headers=mundo.ab)
    assert otra.json()["id"] == food["id"]


@pytest.mark.asyncio
async def test_producto_que_no_existe_404(client: AsyncClient, mundo, off_falso) -> None:  # noqa: F811
    r = await client.post(f"{URL}/off/0000000000000", headers=mundo.aa)
    assert r.status_code == 404
    assert r.json()["detail"] == "Open Food Facts no tiene ese código."


@pytest.mark.asyncio
async def test_producto_sin_calorias_dice_por_que_no_sirve(
    client: AsyncClient,
    mundo,  # noqa: F811
    off_falso,
) -> None:
    r = await client.post(f"{URL}/off/7445072001167", headers=mundo.aa)
    assert r.status_code == 404
    assert "sin las calorías" in r.json()["detail"]


@pytest.mark.asyncio
async def test_open_food_facts_caido_503(
    client: AsyncClient,
    mundo,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def caido(url: str) -> dict:
        raise OSError("sin red")

    monkeypatch.setattr(off, "_fetch_json", caido)
    r = await client.get(f"{URL}/off", headers=mundo.aa, params={"q": "leche"})
    assert r.status_code == 503


@pytest.mark.asyncio
async def test_un_producto_de_off_no_se_edita(client: AsyncClient, mundo, off_falso) -> None:  # noqa: F811
    food = (await client.post(f"{URL}/off/{GALLETA['code']}", headers=mundo.aa)).json()
    cambio = {**ARROZ, "name": food["name"]}
    r = await client.put(f"{URL}/{food['id']}", headers=mundo.ca, json=cambio)
    assert r.status_code == 403


# ── Recetas ──────────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_receta_crea_un_alimento_por_100_g(client: AsyncClient, mundo) -> None:  # noqa: F811
    arroz = (await client.post(URL, headers=mundo.ca, json=ARROZ)).json()
    aceite = (
        await client.post(
            URL,
            headers=mundo.ca,
            json={"name": "Aceite", "kcal": 884, "proteinG": 0, "carbsG": 0, "fatG": 100},
        )
    ).json()
    receta = {
        "name": "Arroz de la casa",
        "ingredients": [
            {"foodId": arroz["id"], "grams": 185},
            {"foodId": aceite["id"], "grams": 10},
        ],
        "cookedWeightG": 555,
        "portions": [{"label": "1 taza", "grams": 160}],
    }
    r = await client.post(f"{URL}/recipe", headers=mundo.ca, json=receta)
    assert r.status_code == 201, r.text
    plato = r.json()
    assert plato["source"] == "custom"
    # (185 x 1.30 + 10 x 8.84) / 555 x 100 = 59.3 kcal por 100 g.
    assert plato["kcal"] == 59.3


@pytest.mark.asyncio
async def test_receta_solo_la_crea_un_coach(client: AsyncClient, mundo) -> None:  # noqa: F811
    arroz = (await client.post(URL, headers=mundo.ca, json=ARROZ)).json()
    receta = {"name": "X", "ingredients": [{"foodId": arroz["id"], "grams": 100}]}
    assert (
        await client.post(f"{URL}/recipe", headers=mundo.aa, json=receta)
    ).status_code == 403


@pytest.mark.asyncio
async def test_receta_con_un_ingrediente_que_no_existe_404(client: AsyncClient, mundo) -> None:  # noqa: F811
    receta = {
        "name": "X",
        "ingredients": [{"foodId": "00000000-0000-0000-0000-000000000000", "grams": 100}],
    }
    assert (
        await client.post(f"{URL}/recipe", headers=mundo.ca, json=receta)
    ).status_code == 404


def test_la_marca_sirve_como_texto_o_como_etiquetas() -> None:
    base = {"code": "1", "product_name": "Pinolillo", "nutriments": {"energy-kcal_100g": 400}}
    assert off.parse({**base, "brands": "Sasa, Otra"}).name == "Pinolillo (Sasa)"
    assert off.parse({**base, "brands": ["xx:de-mi-pais"]}).name == "Pinolillo (De Mi Pais)"
    assert off.parse(base).name == "Pinolillo"


def test_descarta_valores_imposibles() -> None:
    base = {"code": "1", "product_name": "X"}
    assert off.parse({**base, "nutriments": {"energy-kcal_100g": 0}}) is not None  # agua
    assert off.parse({**base, "nutriments": {"energy-kcal_100g": 4500}}) is None
    assert off.parse({**base, "nutriments": {"energy-kcal_100g": 400, "fat_100g": 140}}) is None
    imposible = {
        "energy-kcal_100g": 900,
        "fat_100g": 100,
        "proteins_100g": 15,
        "carbohydrates_100g": 0,
    }
    assert off.parse({**base, "nutriments": imposible}) is None


def test_off_que_responde_404_es_producto_inexistente_no_caida(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """La API de productos responde 404 (con JSON) a un código que no conoce."""
    import io
    import urllib.error
    import urllib.request

    def urlopen(req, timeout):  # noqa: ANN001, ARG001
        body = io.BytesIO(b'{"code":"1","status":0,"status_verbose":"product not found"}')
        raise urllib.error.HTTPError(req.full_url, 404, "Not Found", {}, body)

    monkeypatch.setattr(urllib.request, "urlopen", urlopen)
    assert off._fetch_json(off.BASE + "/api/v2/product/1")["status"] == 0


def test_kcal_que_no_cuadran_con_las_macros_se_recalculan() -> None:
    """Error común en Open Food Facts: kJ cargados como kcal (450 "kcal" de jamón)."""
    jamon = {
        "code": "7441000409067",
        "product_name": "Jamón de pavo",
        "nutriments": {
            "energy-kcal_100g": 450,
            "proteins_100g": 15,
            "carbohydrates_100g": 4,
            "fat_100g": 3,
        },
    }
    assert off.parse(jamon).kcal == 103
    # Si cuadran (o falta alguna macro para saberlo), se respeta lo que dice.
    assert off.parse(GALLETA).kcal == 452
    sin_grasa = {**jamon, "nutriments": {"energy-kcal_100g": 450, "proteins_100g": 15}}
    assert off.parse(sin_grasa).kcal == 450


@pytest.mark.asyncio
async def test_un_alimento_invalido_no_tumba_el_catalogo(
    client: AsyncClient,
    mundo,  # noqa: F811
    session,
) -> None:
    """Pasó en producción: una porción de 2268 g dio 500 a todo el catálogo."""
    import uuid

    from app.models import Food

    malo = Food(
        name="Malo",
        name_norm=f"malo {uuid.uuid4()}",
        source="off",
        source_code=str(uuid.uuid4())[:13],
        kcal=982.2,
        protein_g=15,
        carbs_g=0,
        fat_g=100,
        portions=[{"label": "1 paquete (2268 g)", "grams": 2268.0}],
    )
    session.add(malo)
    await session.commit()
    r = await client.get(URL, headers=mundo.aa)
    assert r.status_code == 200
    assert str(malo.id) not in {f["id"] for f in r.json()["foods"]}
