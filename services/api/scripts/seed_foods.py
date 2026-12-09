"""Siembra el catalogo de alimentos con la tabla del INCAP.

    python -m scripts.seed_foods

Es **idempotente**: identifica cada alimento por su codigo del INCAP y
actualiza el que ya exista en vez de duplicarlo. Se puede correr en cada
despliegue sin pensarlo. Los alimentos `custom` que agregan los coaches no se
tocan nunca.

Los datos estan en `data/foods_ca.csv`: una lista corta (unos 150) de lo que de
verdad comen los atletas, no la tabla completa, para que buscar "pollo" no
devuelva cuarenta resultados. Los valores son los de la tabla, por 100 g de
parte comestible; los nombres y las porciones caseras son nuestros.

Si un valor parece mal, no se corrige aqui: el CSV dice lo que dice la tabla.
Se agrega un `custom` desde la app.
"""

from __future__ import annotations

import asyncio
import csv
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.session import build_engine, build_sessionmaker
from app.models import Food, FoodSource
from app.models.nutrition import MICROS, normalize_name

DATA = Path(__file__).resolve().parents[1] / "data" / "foods_ca.csv"


@dataclass(frozen=True)
class FoodSeed:
    source_code: str
    name: str
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    portions: tuple[tuple[str, float], ...]
    #: Vacío en el CSV = None (sin dato).
    micros: dict[str, float | None]


def _portions(raw: str) -> tuple[tuple[str, float], ...]:
    """`1 taza=180|1 unidad=50` -> (("1 taza", 180.0), ("1 unidad", 50.0))."""
    out = []
    for part in filter(None, raw.split("|")):
        label, grams = part.rsplit("=", 1)
        out.append((label.strip(), float(grams)))
    return tuple(out)


def load_csv(path: Path = DATA) -> list[FoodSeed]:
    with path.open(encoding="utf-8", newline="") as f:
        rows = csv.DictReader(line for line in f if not line.startswith("#"))
        return [
            FoodSeed(
                source_code=r["source_code"],
                name=r["name"],
                kcal=float(r["kcal"]),
                protein_g=float(r["protein_g"]),
                carbs_g=float(r["carbs_g"]),
                fat_g=float(r["fat_g"]),
                portions=_portions(r["portions"]),
                micros={k: float(r[k]) if r[k] else None for k in MICROS},
            )
            for r in rows
        ]


async def seed_session(session: AsyncSession) -> tuple[int, int]:
    """Siembra en una sesion ya abierta. Devuelve (creados, actualizados)."""
    existing = {
        f.source_code: f
        for f in (
            await session.execute(select(Food).where(Food.source == FoodSource.INCAP.value))
        ).scalars()
    }

    created = updated = 0
    now = datetime.now(UTC)
    for item in load_csv():
        row = existing.get(item.source_code)
        if row is None:
            row = Food(source=FoodSource.INCAP.value, source_code=item.source_code)
            row.created_at = now
            session.add(row)
            created += 1
        else:
            updated += 1
        row.name = item.name
        row.name_norm = normalize_name(item.name)
        row.kcal = item.kcal
        row.protein_g = item.protein_g
        row.carbs_g = item.carbs_g
        row.fat_g = item.fat_g
        for key, value in item.micros.items():
            setattr(row, key, value)
        # Las porciones que un coach agrego a mano se conservan: la semilla
        # solo pone las suyas si la fila no tiene ninguna.
        if not row.portions:
            row.portions = [{"label": label, "grams": grams} for label, grams in item.portions]
        # Que el movil vea el cambio en su siguiente sincronizacion.
        row.updated_at = now

    await session.flush()
    return created, updated


async def seed() -> tuple[int, int]:
    """Devuelve (creados, actualizados)."""
    engine = build_engine(get_settings())
    factory = build_sessionmaker(engine)
    async with factory() as session:
        result = await seed_session(session)
        await session.commit()
    await engine.dispose()
    return result


def main() -> None:
    created, updated = asyncio.run(seed())
    print(f"Alimentos sembrados: {created} nuevos, {updated} actualizados.")


if __name__ == "__main__":
    main()
