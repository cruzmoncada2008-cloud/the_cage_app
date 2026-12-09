"""Recetas: un plato hecho de ingredientes, como un alimento más.

Se suman las macros de cada ingrediente según sus gramos y se reparten por
100 g del plato YA HECHO: el arroz absorbe agua y lo frito la pierde, así que
el peso final no es la suma de los crudos. Si no se pesó, se usa la suma.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Ingredient:
    """Un ingrediente y cuánto lleva. Los valores son por 100 g."""

    grams: float
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


@dataclass(frozen=True)
class Per100:
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


def recipe_per100(ingredients: list[Ingredient], cooked_weight_g: float | None) -> Per100:
    total = cooked_weight_g if cooked_weight_g else sum(i.grams for i in ingredients)

    def per100(attr: str) -> float:
        amount = sum(getattr(i, attr) * i.grams / 100 for i in ingredients)
        return round(amount / total * 100, 1)

    return Per100(
        kcal=per100("kcal"),
        protein_g=per100("protein_g"),
        carbs_g=per100("carbs_g"),
        fat_g=per100("fat_g"),
    )
