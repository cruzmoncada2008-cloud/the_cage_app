"""Open Food Facts: buscar productos y traer uno por su código de barras.

Lo llama el servidor, no el móvil: así un producto que alguien importa queda
en el catálogo del gym para todos, y el móvil sigue hablando con un solo
servidor. Sin dependencias nuevas: `urllib` de la librería estándar, en un
hilo aparte para no bloquear el bucle de eventos.

Open Food Facts pide un User-Agent que identifique la app.
"""

from __future__ import annotations

import asyncio
import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote, urlencode

BASE = "https://world.openfoodfacts.org"
#: El buscador nuevo. El viejo (`/cgi/search.pl`) permite unas 10 búsquedas por
#: minuto y responde 503 en cuanto se satura; traer un producto por código sigue
#: en BASE, que tiene un límite mucho más alto.
SEARCH = "https://search.openfoodfacts.org"
USER_AGENT = "TheCage/1.0 (nutricion de un gimnasio)"
FIELDS = "code,product_name,brands,nutriments,serving_quantity"
TIMEOUT_S = 8


class OffUnavailable(Exception):
    """Open Food Facts no respondió (sin red, caído o respuesta rota)."""


class OffIncomplete(Exception):
    """Open Food Facts tiene el producto, pero sin calorías o sin nombre."""


@dataclass(frozen=True)
class OffProduct:
    code: str
    name: str
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    #: Gramos de una porción, si el producto la trae.
    serving_g: float | None


def _fetch_json(url: str) -> dict[str, Any]:
    """La única función que sale a internet. Los tests la reemplazan."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:  # noqa: S310 (URL fija https)
            return json.load(resp)
    except urllib.error.HTTPError as exc:
        # La API de productos responde 404 a un código que no conoce, con un JSON
        # que lo dice ("status": 0). Eso no es una caída: es "no existe".
        if exc.code == 404:
            return json.load(exc)
        raise


async def _get(url: str) -> dict[str, Any]:
    try:
        # Se busca `_fetch_json` al llamar (no al importar) para que los tests la cambien.
        return await asyncio.to_thread(lambda: _fetch_json(url))
    except (OSError, ValueError) as exc:
        raise OffUnavailable(str(exc)) from exc


def _number(nutriments: dict[str, Any], key: str) -> float | None:
    value = nutriments.get(key)
    try:
        return round(float(value), 1) if value is not None else None
    except (TypeError, ValueError):
        return None


def _brand(raw: Any) -> str:
    """La primera marca. La API de productos la da como texto ("Sasa, Otra");
    el buscador, como etiquetas (["xx:de-mi-pais"])."""
    if isinstance(raw, list):
        first = str(raw[0]) if raw else ""
        return first.split(":", 1)[-1].replace("-", " ").strip().title()
    return str(raw or "").split(",")[0].strip()


def parse(p: dict[str, Any]) -> OffProduct | None:
    """Un producto de OFF, o None si le faltan las kcal o el nombre (no sirve para apuntar)."""
    nutriments = p.get("nutriments") or {}
    kcal = _number(nutriments, "energy-kcal_100g")
    name = (p.get("product_name") or "").strip()
    code = str(p.get("code") or "").strip()
    if kcal is None or not name or not code:
        return None
    raw = [_number(nutriments, k) for k in ("proteins_100g", "carbohydrates_100g", "fat_100g")]
    macros = [m or 0.0 for m in raw]
    # Open Food Facts lo llena cualquiera: un valor imposible es un error de captura.
    # (0 kcal sí existe: agua, refrescos sin azúcar.)
    if not 0 <= kcal <= 900 or any(m > 100 for m in macros):
        return None
    # Otro error común: kJ cargados como kcal (450 "kcal" en un jamón de 103).
    # Si están las tres macros y las kcal no cuadran ni de lejos, mandan las
    # macros (4/4/9). El margen deja pasar la fibra y el alcohol.
    if None not in raw:
        atwater = 4 * macros[0] + 4 * macros[1] + 9 * macros[2]
        if abs(kcal - atwater) > max(40, 0.3 * atwater):
            kcal = round(atwater, 1)
    brand = _brand(p.get("brands"))
    full = f"{name} ({brand})" if brand else name
    serving = _number(p, "serving_quantity")
    return OffProduct(
        code=code,
        name=full[:120],
        kcal=kcal,
        protein_g=_number(nutriments, "proteins_100g") or 0.0,
        carbs_g=_number(nutriments, "carbohydrates_100g") or 0.0,
        fat_g=_number(nutriments, "fat_100g") or 0.0,
        serving_g=serving if serving and serving > 0 else None,
    )


async def search(query: str) -> list[OffProduct]:
    params = urlencode({"q": query, "page_size": 20, "fields": FIELDS})
    data = await _get(f"{SEARCH}/search?{params}")
    return [p for p in (parse(x) for x in data.get("hits") or []) if p is not None]


async def product(code: str) -> OffProduct | None:
    data = await _get(f"{BASE}/api/v2/product/{quote(code)}?fields={FIELDS}")
    if data.get("status") != 1:
        return None
    found = parse(data.get("product") or {})
    if found is None:
        raise OffIncomplete(code)
    return found
