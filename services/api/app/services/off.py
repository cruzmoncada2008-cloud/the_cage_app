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
import re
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
FIELDS = (
    "code,product_name,product_name_es,brands,nutriments,serving_size,serving_quantity,"
    "product_quantity,product_quantity_unit"
)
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
    #: Porciones con su unidad de verdad (ver `portions_for`): (etiqueta, gramos).
    portions: tuple[tuple[str, float], ...] = ()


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
    name = _tidy((p.get("product_name_es") or p.get("product_name") or "").strip())
    code = str(p.get("code") or "").strip()
    if kcal is None or not name or not code:
        return None
    raw = [_number(nutriments, k) for k in ("proteins_100g", "carbohydrates_100g", "fat_100g")]
    macros = [m or 0.0 for m in raw]
    # Open Food Facts lo llena cualquiera: un valor imposible es un error de captura.
    # (0 kcal sí existe: agua, refrescos sin azúcar.)
    # Tampoco pueden sumar más de 100 g en 100 g (con un poco de margen por redondeo).
    if not 0 <= kcal <= 900 or any(m > 100 for m in macros) or sum(macros) > 105:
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
    return OffProduct(
        code=code,
        name=full[:120],
        kcal=kcal,
        protein_g=_number(nutriments, "proteins_100g") or 0.0,
        carbs_g=_number(nutriments, "carbohydrates_100g") or 0.0,
        fat_g=_number(nutriments, "fat_100g") or 0.0,
        portions=tuple(portions_for(p, name)),
    )


def _tidy(name: str) -> str:
    """ "GALLETAS MARIA" -> "Galletas maria": los nombres en mayúsculas gritan."""
    return name[:1] + name[1:].lower() if name.isupper() else name


#: Unidades de la etiqueta (inglés o español) -> (singular, plural) en español.
UNITS: dict[str, tuple[str, str]] = {}
for _words, _es in (
    ("slice slices rebanada rebanadas tajada tajadas", ("rebanada", "rebanadas")),
    (
        "cookie cookies galleta galletas galletita galletitas biscuit biscuits",
        ("galleta", "galletas"),
    ),
    ("cup cups taza tazas", ("taza", "tazas")),
    ("tbsp tablespoon tablespoons cucharada cucharadas cda cdas", ("cucharada", "cucharadas")),
    ("tsp teaspoon teaspoons cucharadita cucharaditas cdta", ("cucharadita", "cucharaditas")),
    ("bar bars barra barras", ("barra", "barras")),
    ("piece pieces pieza piezas unidad unidades unit units u uds pza", ("unidad", "unidades")),
    ("bottle botella", ("botella", "botellas")),
    ("can lata", ("lata", "latas")),
    ("glass vaso", ("vaso", "vasos")),
    ("scoop scoops medida medidas", ("medida", "medidas")),
    ("tortilla tortillas", ("tortilla", "tortillas")),
    ("sausage sausages salchicha salchichas", ("salchicha", "salchichas")),
    ("egg eggs huevo huevos", ("huevo", "huevos")),
    ("sobre sobres sachet", ("sobre", "sobres")),
):
    for _w in _words.split():
        UNITS[_w] = _es

_SERVING = re.compile(
    r"^\s*(\d+(?:[.,]\d+)?)\s+([^\d()]+?)\s*\(?\s*(\d+(?:[.,]\d+)?)\s*(?:g|gr|ml)\b",
    re.IGNORECASE,
)

#: Si la etiqueta no dice la unidad, el nombre la delata. ponytail: palabras
#: clave en español e inglés; ampliar la lista si aparecen productos nuevos.
_BY_NAME: tuple[tuple[re.Pattern[str], str, float], ...] = (
    (
        re.compile(
            r"jam[oó]n|\bham\b|mortadela|salami|pepperoni|pastrami|pechuga de pavo", re.I
        ),
        "rebanada",
        20.0,
    ),
    (
        re.compile(r"queso.*(rebanad|americano|sandwich|slice)|cheese slice", re.I),
        "rebanada",
        20.0,
    ),
    (re.compile(r"pan .*(molde|sandwich|sándwich)|sliced bread", re.I), "rebanada", 25.0),
    (re.compile(r"tocino|bacon", re.I), "tira", 10.0),
    (re.compile(r"salchich|hot ?dog|wiener|frankfurt", re.I), "salchicha", 45.0),
)


#: El máximo de una porción en el API (`PortionIO.grams`).
MAX_PORTION_G = 2000


def _num(text: str) -> float:
    return float(text.replace(",", "."))


def portions_for(p: dict[str, Any], name: str) -> list[tuple[str, float]]:
    """Las porciones de un producto, con su unidad de verdad cuando se puede:
    1. la que dice la etiqueta ("2 slices (28 g)" -> 1 rebanada de 14 g);
    2. si no, la que delata el nombre (un jamón va por rebanada);
    3. el paquete o envase entero, si se sabe cuánto trae;
    4. "1 porción" de la etiqueta solo si no hay nada mejor."""
    out: list[tuple[str, float]] = []
    serving = str(p.get("serving_size") or "")
    m = _SERVING.match(serving)
    unit = UNITS.get(m.group(2).strip().lower()) if m else None
    if m and unit:
        count, grams = _num(m.group(1)), _num(m.group(3))
        if count > 0 and grams > 0:
            out.append((f"1 {unit[0]}", round(grams / count, 1)))
            if count > 1 and count == int(count):
                out.append((f"{int(count)} {unit[1]}", round(grams, 1)))
    if not out:
        for pattern, label, grams in _BY_NAME:
            if pattern.search(name):
                out.append((f"1 {label}", grams))
                break
    qty, qty_unit = p.get("product_quantity"), str(p.get("product_quantity_unit") or "g")
    try:
        qty_f = float(qty) if qty is not None else 0.0
    except (TypeError, ValueError):
        qty_f = 0.0
    if 10 <= qty_f <= MAX_PORTION_G and qty_unit in ("g", "ml"):
        kind = "envase" if qty_unit == "ml" else "paquete"
        out.append((f"1 {kind} ({qty_f:g} {qty_unit})", round(qty_f, 1)))
    if not out:
        serving_g = _number(p, "serving_quantity")
        if serving_g and 0 < serving_g <= MAX_PORTION_G:
            out.append(("1 porción", serving_g))
    # Los mismos límites que el API (PortionIO): una porción fuera de rango
    # tumbaría la sincronización del catálogo entero.
    return [(label[:40], g) for label, g in out if 0 < g <= MAX_PORTION_G][:4]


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
