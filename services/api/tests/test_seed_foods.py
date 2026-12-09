"""La semilla de alimentos del INCAP.

Un dedazo en una fila (las kcal de otro alimento, una coma corrida) no se ve
leyendo el CSV, pero el atleta lo sufre en cada comida. La prueba de Atwater
lo caza: proteina y carbos dan 4 kcal por gramo y la grasa 9.
"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Food
from scripts.seed_foods import DATA_OFF, load_csv, seed_session

#: Donde la suma 4/4/9 no cuadra por buenas razones: el alcohol aporta
#: 7 kcal por gramo y no es proteina, grasa ni carbohidrato.
ATWATER_EXCEPCIONES = {"17009", "17010"}


def test_csv_carga_y_tiene_al_menos_140() -> None:
    assert len(load_csv()) >= 140


def test_codigos_y_nombres_unicos() -> None:
    filas = load_csv()
    assert len({f.source_code for f in filas}) == len(filas)
    assert len({f.name.lower() for f in filas}) == len(filas)


def test_atwater_cuadra() -> None:
    malos = [
        (f.source_code, f.name)
        for f in load_csv()
        if f.source_code not in ATWATER_EXCEPCIONES
        and abs(4 * f.protein_g + 4 * f.carbs_g + 9 * f.fat_g - f.kcal) > max(25, 0.2 * f.kcal)
    ]
    assert not malos, f"filas cuyas macros no dan sus kcal: {malos}"


def test_porciones_positivas() -> None:
    malas = [
        f.name for f in load_csv() for _label, grams in f.portions if not 0 < grams <= 2000
    ]
    assert not malas


@pytest.mark.asyncio
async def test_seed_es_idempotente(session: AsyncSession) -> None:
    n = len(load_csv())
    total_csv = n + len(load_csv(DATA_OFF))
    assert await seed_session(session) == (total_csv, 0)
    # La segunda vez no hay nada nuevo ni cambiado.
    assert await seed_session(session) == (0, 0)

    # Solo los codigos del CSV: otros tests dejan filas INCAP de prueba
    # confirmadas en la base compartida.
    codigos = [f.source_code for f in load_csv()]
    total = await session.scalar(
        select(func.count())
        .select_from(Food)
        .where(Food.source == "incap", Food.source_code.in_(codigos))
    )
    assert total == n


def test_la_imagen_de_produccion_lleva_los_datos() -> None:
    """Sin esto, `fly ssh console -C "python -m scripts.seed_foods"` revienta
    en produccion con un FileNotFoundError que ningun otro test ve."""
    from pathlib import Path

    api_root = Path(__file__).resolve().parents[1]
    dockerfile = (api_root / "Dockerfile").read_text(encoding="utf-8")
    assert "COPY --chown=cage:cage data ./data" in dockerfile


@pytest.mark.asyncio
async def test_seed_carga_micronutrientes_y_deja_vacio_lo_que_no_hay(
    session: AsyncSession,
) -> None:
    await seed_session(session)
    rows = {
        f.source_code: f
        for f in (
            await session.execute(select(Food).where(Food.source_code.in_(["9035", "13004"])))
        ).scalars()
    }
    frijol = rows["9035"]
    assert (frijol.fiber_g, frijol.calcium_mg, frijol.iron_mg) == (7.4, 28, 2.94)
    assert (frijol.vitamin_c_mg, frijol.sodium_mg) == (1, 2)
    # Fila incompleta en la tabla: mejor sin dato que un valor de otra columna.
    assert rows["13004"].fiber_g is None


def test_micronutrientes_en_rangos_razonables() -> None:
    for f in load_csv():
        m = f.micros
        assert all(v is None or v >= 0 for v in m.values()), f.name
        assert m["fiber_g"] is None or m["fiber_g"] <= 100, f.name
        assert m["sodium_mg"] is None or m["sodium_mg"] <= 40000, f.name


@pytest.mark.asyncio
async def test_seed_pone_sus_porciones_y_conserva_las_del_coach(session: AsyncSession) -> None:
    await seed_session(session)
    pollo = (await session.execute(select(Food).where(Food.source_code == "3024"))).scalar_one()
    # Como estaba antes, más una porción que agregó un coach.
    pollo.portions = [{"label": "1 porción", "grams": 120}, {"label": "1 plato", "grams": 200}]
    await session.flush()

    await seed_session(session)
    labels = [p["label"] for p in pollo.portions]
    assert labels[:2] == ["1 muslo", "1 pierna"]
    assert "1 plato" in labels  # la del coach se queda
    assert "1 porción" not in labels  # la genérica de antes se va


@pytest.mark.asyncio
async def test_seed_carga_los_productos_de_open_food_facts(session: AsyncSession) -> None:
    await seed_session(session)
    jamon = (
        await session.execute(
            select(Food).where(Food.source == "off", Food.source_code == "7441000409067")
        )
    ).scalar_one()
    assert jamon.kcal == 103
    assert jamon.portions[0] == {"label": "1 rebanada", "grams": 20.0}
    codes = {f.source_code for f in load_csv(DATA_OFF)}
    n = (
        await session.execute(
            select(func.count())
            .select_from(Food)
            .where(Food.source == "off", Food.source_code.in_(codes))
        )
    ).scalar_one()
    assert n == len(codes) > 4000


@pytest.mark.asyncio
async def test_seed_sin_cambios_no_marca_nada_como_cambiado(session: AsyncSession) -> None:
    """Si no cambió, el móvil no tiene por qué volver a bajarlo."""
    await seed_session(session)
    antes = {f.id: f.updated_at for f in (await session.execute(select(Food))).scalars()}
    await seed_session(session)
    despues = {f.id: f.updated_at for f in (await session.execute(select(Food))).scalars()}
    assert antes == despues


def test_toda_fila_de_los_csv_pasa_la_validacion_del_api() -> None:
    """Una sola porción fuera de rango tumba la sincronización del catálogo entero."""
    from app.api.dto import FoodIn

    for path in (None, DATA_OFF):
        for f in load_csv(path) if path else load_csv():
            FoodIn(
                name=f.name,
                kcal=f.kcal,
                protein_g=f.protein_g,
                carbs_g=f.carbs_g,
                fat_g=f.fat_g,
                portions=[{"label": label, "grams": grams} for label, grams in f.portions],
            )


def test_la_semilla_descarta_porciones_que_el_api_no_acepta() -> None:
    from scripts.seed_foods import merge_portions

    actuales = [
        {"label": "1 paquete (2268 g)", "grams": 2268.0},
        {"label": "1 plato", "grams": 300},
    ]
    assert merge_portions((("1 rebanada", 20.0),), actuales) == [
        {"label": "1 rebanada", "grams": 20.0},
        {"label": "1 plato", "grams": 300},
    ]
