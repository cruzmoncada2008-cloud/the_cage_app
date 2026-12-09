"""Arma `data/foods_off_ca.csv`: productos empacados vendidos en Centroamérica,
de Open Food Facts, para que escanear funcione al instante (y sin señal).

Uso (desde services/api):

    python -m scripts.build_foods_off            # baja de Open Food Facts y arma el CSV
    python -m scripts.build_foods_off crudo.jsonl  # arma el CSV desde una descarga guardada

No corre en producción: el CSV queda en el repo y lo carga `seed_foods`.
Pasa los mismos filtros que el escáner (`app.services.off.parse`) y además
pide las tres macros: un producto sin ellas casi siempre es una ficha a medias.

Los datos de Open Food Facts son de sus colaboradores, bajo la licencia ODbL.
"""

from __future__ import annotations

import csv
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from app.services.off import FIELDS, SEARCH, USER_AGENT, parse

OUT = Path(__file__).resolve().parents[1] / "data" / "foods_off_ca.csv"
COUNTRIES = ("nicaragua", "costa-rica", "honduras", "el-salvador", "guatemala", "panama")
#: Los micronutrientes de Open Food Facts vienen en gramos por 100 g.
MICROS = {
    "fiber_g": ("fiber_100g", 1),
    "calcium_mg": ("calcium_100g", 1000),
    "iron_mg": ("iron_100g", 1000),
    "vitamin_c_mg": ("vitamin-c_100g", 1000),
    "sodium_mg": ("sodium_100g", 1000),
}
HEADER = (
    "# Fuente: Open Food Facts (https://world.openfoodfacts.org), productos vendidos en\n"
    "# Centroamerica. Datos de sus colaboradores bajo la licencia ODbL.\n"
    "# Valores por 100 g. Generado por scripts/build_foods_off.py: no editar a mano.\n"
)


def download() -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    for country in COUNTRIES:
        page = 1
        while True:
            params = {
                "q": f'countries:"en:{country}"',
                "page_size": 100,
                "page": page,
                "fields": FIELDS + ",countries_tags",
            }
            url = f"{SEARCH}/search?{urllib.parse.urlencode(params)}"
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 (URL fija https)
                data = json.load(resp)
            for hit in data.get("hits", []):
                seen.setdefault(str(hit.get("code")), hit)
            print(country, page, "/", data.get("page_count"), flush=True)
            if page >= (data.get("page_count") or 0):
                break
            page += 1
            time.sleep(1)  # Una petición por segundo: es un servicio gratuito.
    return list(seen.values())


def _micro(nutriments: dict[str, Any], key: str, factor: int) -> str:
    value = nutriments.get(key)
    try:
        v = float(value) * factor
    except (TypeError, ValueError):
        return ""
    return f"{round(v, 2):g}" if 0 <= v < 100_000 else ""


def build(hits: list[dict[str, Any]]) -> list[dict[str, str]]:
    rows: dict[str, dict[str, str]] = {}
    for hit in hits:
        nutriments = hit.get("nutriments") or {}
        if any(
            nutriments.get(k) is None
            for k in ("proteins_100g", "carbohydrates_100g", "fat_100g")
        ):
            continue
        product = parse(hit)
        if product is None or not product.code.isdigit():
            continue
        rows[product.code] = {
            "source_code": product.code,
            "name": product.name,
            "kcal": f"{product.kcal:g}",
            "protein_g": f"{product.protein_g:g}",
            "carbs_g": f"{product.carbs_g:g}",
            "fat_g": f"{product.fat_g:g}",
            "portions": "|".join(f"{label}={grams:g}" for label, grams in product.portions),
            **{col: _micro(nutriments, key, factor) for col, (key, factor) in MICROS.items()},
        }
    return sorted(rows.values(), key=lambda r: r["name"].lower())


def main() -> None:
    if len(sys.argv) > 1:
        with open(sys.argv[1], encoding="utf-8") as f:
            hits = [json.loads(line) for line in f]
    else:
        hits = download()
    rows = build(hits)
    fields = [
        "source_code",
        "name",
        "kcal",
        "protein_g",
        "carbs_g",
        "fat_g",
        "portions",
        *MICROS,
    ]
    with OUT.open("w", encoding="utf-8", newline="") as f:
        f.write(HEADER)
        writer = csv.DictWriter(f, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} productos de {len(hits)} descargados -> {OUT.name}")


if __name__ == "__main__":
    main()
