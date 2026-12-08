"""Las metas diarias de nutricion.

Los numeros esperados estan calculados a mano con las ecuaciones IOM 2005, no
copiados de la salida del codigo: si alguien toca una constante, estos tests
lo dicen.
"""

from __future__ import annotations

from datetime import date

from app.domain.nutrition import (
    ActivityLevel,
    Body,
    Overrides,
    Phase,
    Sex,
    Targets,
    age_on,
    daily_targets,
    rest_tdee,
)

H = Body(Sex.M, 30, 180, 80, ActivityLevel.ACTIVO)
M = Body(Sex.F, 25, 165, 60, ActivityLevel.SEDENTARIO)


def test_tdee_iom_hombre() -> None:
    assert round(rest_tdee(H)) == 3165


def test_tdee_iom_mujer() -> None:
    assert round(rest_tdee(M)) == 1948


def test_descanso_mantener() -> None:
    assert daily_targets(H, Phase.MANTENER, False) == Targets(3165, 160, 433, 88)


def test_entreno_suma_met_por_kg_por_hora() -> None:
    # 5.0 MET x 80 kg x 1.25 h = 500 kcal sobre el descanso.
    assert daily_targets(H, Phase.MANTENER, True).kcal == 3665


def test_definicion() -> None:
    assert daily_targets(H, Phase.DEFINICION, False) == Targets(2665, 176, 324, 74)


def test_volumen() -> None:
    assert daily_targets(H, Phase.VOLUMEN, False).kcal == 3465


def test_override_solo_kcal_recalcula_el_resto() -> None:
    """Si el coach solo fija las kcal, grasa y carbos salen de ESAS kcal."""
    assert daily_targets(H, Phase.MANTENER, False, Overrides(kcal=2500)) == Targets(
        2500, 160, 310, 69
    )


def test_los_cuatro_overrides_salen_tal_cual() -> None:
    assert daily_targets(H, Phase.MANTENER, False, Overrides(2000, 150, 150, 70)) == Targets(
        2000, 150, 150, 70
    )


def test_carbos_nunca_negativos() -> None:
    mucha_proteina = Overrides(kcal=2000, protein_g=400)
    assert daily_targets(H, Phase.MANTENER, False, mucha_proteina).carbs_g == 0


def test_edad_antes_y_despues_del_cumple() -> None:
    assert age_on(date(1996, 6, 15), date(2026, 6, 14)) == 29
    assert age_on(date(1996, 6, 15), date(2026, 6, 15)) == 30
