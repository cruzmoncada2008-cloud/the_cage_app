"""Lo que se suma a las metas del día: actividades, ritmo semanal, agua y recetas.

Los valores esperados salen de las fórmulas a mano, no de la salida del código.
"""

from __future__ import annotations

import pytest

from app.domain.activities import ACTIVITIES, activity_kcal
from app.domain.nutrition import (
    ActivityLevel,
    Body,
    Phase,
    Sex,
    Targets,
    daily_targets,
    water_goal_ml,
)
from app.domain.recipes import Ingredient, recipe_per100

H = Body(Sex.M, 30, 180, 80, ActivityLevel.ACTIVO)


def test_actividad_met_por_kg_por_hora() -> None:
    # Correr a 8 km/h: 8.3 MET x 80 kg x 0.5 h = 332 kcal.
    assert activity_kcal(ACTIVITIES["correr_8"].met, 80, 30) == 332


def test_catalogo_de_actividades_coherente() -> None:
    assert len(ACTIVITIES) >= 20
    assert all(a.met > 1 and a.name for a in ACTIVITIES.values())
    assert all(code == a.code for code, a in ACTIVITIES.items())


def test_las_actividades_suman_a_las_kcal_del_dia() -> None:
    base = daily_targets(H, Phase.MANTENER, False)
    con = daily_targets(H, Phase.MANTENER, False, extra_kcal=320)
    assert con.kcal == base.kcal + 320
    # La proteína es por kilo: no cambia por salir a correr.
    assert con.protein_g == base.protein_g


def test_ritmo_semanal_reemplaza_el_ajuste_de_la_fase() -> None:
    # -0.5 kg/semana = -550 kcal/día (7700 kcal por kg / 7 días = 1100 por kg).
    t = daily_targets(H, Phase.DEFINICION, False, weekly_rate_kg=-0.5)
    assert t.kcal == 3165 - 550
    # Ganar 0.25 kg/semana: +275.
    assert daily_targets(H, Phase.VOLUMEN, False, weekly_rate_kg=0.25).kcal == 3165 + 275


def test_ritmo_cero_es_mantener() -> None:
    assert daily_targets(H, Phase.DEFINICION, False, weekly_rate_kg=0).kcal == 3165


def test_el_override_del_coach_sigue_mandando() -> None:
    from app.domain.nutrition import Overrides

    t = daily_targets(
        H, Phase.MANTENER, False, Overrides(kcal=2500), extra_kcal=400, weekly_rate_kg=-1
    )
    assert t == Targets(2500, 160, 310, 69)


@pytest.mark.parametrize(("kg", "ml"), [(80, 2800), (60, 2100), (72.3, 2550)])
def test_agua_35_ml_por_kilo_redondeado_a_50(kg: float, ml: int) -> None:
    assert water_goal_ml(kg) == ml


def test_receta_por_100_g_del_plato_cocido() -> None:
    """Arroz crudo 185 g (360 kcal/100) + aceite 10 g (884 kcal/100), con 555 g
    al final: (666 + 88.4) / 555 * 100 = 135.9 kcal por 100 g."""
    arroz = Ingredient(grams=185, kcal=360, protein_g=6.61, carbs_g=79.34, fat_g=0.58)
    aceite = Ingredient(grams=10, kcal=884, protein_g=0, carbs_g=0, fat_g=100)
    per100 = recipe_per100([arroz, aceite], cooked_weight_g=555)
    assert per100.kcal == 135.9
    assert per100.protein_g == 2.2
    assert per100.carbs_g == 26.4
    assert per100.fat_g == 2.0


def test_receta_sin_peso_final_usa_la_suma_de_ingredientes() -> None:
    a = Ingredient(grams=100, kcal=100, protein_g=10, carbs_g=10, fat_g=1)
    b = Ingredient(grams=100, kcal=300, protein_g=0, carbs_g=50, fat_g=10)
    assert recipe_per100([a, b], cooked_weight_g=None).kcal == 200
