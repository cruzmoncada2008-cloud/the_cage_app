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
from scripts.seed_foods import load_csv, seed_session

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
    assert await seed_session(session) == (n, 0)
    assert await seed_session(session) == (0, n)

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
