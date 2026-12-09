"""Metas diarias de nutricion: kcal, proteina, carbos y grasa.

Funciones puras, sin base de datos. El motor SUGIERE estas metas; el coach las
puede sobrescribir una por una (`Overrides`) y lo que el fije manda.

De donde sale cada numero:

- **Gasto de un dia de descanso**: ecuaciones del IOM (2005), las mismas de
  las Dietary Reference Intakes. Usan edad, peso, altura y un coeficiente de
  actividad (PA) del dia a dia, SIN contar el gym.
- **Dia de entreno**: se suma el gasto de una sesion de fuerza como MET x kg x
  horas (Compendio de Actividades Fisicas 2024). Las horas son fijas a
  proposito: la duracion real no se conoce bien, porque el servidor fecha el
  inicio y el cierre de una sesion cuando le llegan, y con la cola offline eso
  puede ser horas despues. Si un atleta entrena mucho mas, lo corrige el coach.
- **Fase**: un ajuste fijo de kcal sobre el gasto.
- **Macros**: proteina por kilo, grasa como parte de las kcal y carbos con lo
  que sobra. Por kilo y no por porcentaje porque el atleta de fuerza necesita
  la proteina segun su masa, no segun lo que coma.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from enum import StrEnum


class Sex(StrEnum):
    M = "m"
    F = "f"


class ActivityLevel(StrEnum):
    """Lo que se mueve el atleta FUERA del gym: trabajo, caminar, etc."""

    SEDENTARIO = "sedentario"
    POCO_ACTIVO = "poco_activo"
    ACTIVO = "activo"
    MUY_ACTIVO = "muy_activo"


class Phase(StrEnum):
    MANTENER = "mantener"
    VOLUMEN = "volumen"
    DEFINICION = "definicion"


# ponytail: constantes ajustables. Son puntos de partida razonables para un
# atleta de fuerza, no dogma; el coach corrige por atleta con los overrides.

#: Coeficiente de actividad (PA) del IOM, por sexo.
PA: dict[ActivityLevel, dict[Sex, float]] = {
    ActivityLevel.SEDENTARIO: {Sex.M: 1.0, Sex.F: 1.0},
    ActivityLevel.POCO_ACTIVO: {Sex.M: 1.12, Sex.F: 1.14},
    ActivityLevel.ACTIVO: {Sex.M: 1.27, Sex.F: 1.27},
    ActivityLevel.MUY_ACTIVO: {Sex.M: 1.54, Sex.F: 1.45},
}

#: Entrenamiento de fuerza, intensidad moderada-alta (Compendio 2024).
TRAINING_MET = 5.0
TRAINING_HOURS = 1.25

PHASE_KCAL: dict[Phase, int] = {
    Phase.MANTENER: 0,
    Phase.VOLUMEN: 300,
    Phase.DEFINICION: -500,
}

#: Gramos de proteina por kilo. En definicion se sube para proteger musculo.
PROTEIN_G_PER_KG: dict[Phase, float] = {
    Phase.MANTENER: 2.0,
    Phase.VOLUMEN: 2.0,
    Phase.DEFINICION: 2.2,
}

FAT_SHARE = 0.25

#: Un kilo de grasa son unas 7700 kcal: perder o ganar 1 kg por semana son
#: 1100 kcal por día de diferencia.
KCAL_PER_WEEKLY_KG = 1100

#: Agua: 35 ml por kilo, redondeado a 50 ml (un buen punto de partida).
WATER_ML_PER_KG = 35


@dataclass(frozen=True)
class Body:
    sex: Sex
    age_years: int
    height_cm: float
    weight_kg: float
    activity: ActivityLevel


@dataclass(frozen=True)
class Overrides:
    """Lo que el coach fija a mano. None = que lo calcule el motor."""

    kcal: int | None = None
    protein_g: int | None = None
    carbs_g: int | None = None
    fat_g: int | None = None


@dataclass(frozen=True)
class Targets:
    kcal: int
    protein_g: int
    carbs_g: int
    fat_g: int


def age_on(birthdate: date, day: date) -> int:
    """Años cumplidos ese dia."""
    before_birthday = (day.month, day.day) < (birthdate.month, birthdate.day)
    return day.year - birthdate.year - int(before_birthday)


def rest_tdee(body: Body) -> float:
    """Gasto total de un dia sin entrenar (IOM 2005). Altura en metros."""
    pa = PA[body.activity][body.sex]
    m = body.height_cm / 100
    if body.sex == Sex.M:
        return 864 - 9.72 * body.age_years + pa * (14.2 * body.weight_kg + 503 * m)
    return 387 - 7.31 * body.age_years + pa * (10.9 * body.weight_kg + 660.7 * m)


def daily_targets(
    body: Body,
    phase: Phase,
    training_day: bool,
    overrides: Overrides | None = None,
    extra_kcal: float = 0,
    weekly_rate_kg: float | None = None,
) -> Targets:
    """Las metas de un dia.

    El orden importa para que los numeros cuadren cuando el coach fija solo
    algunos: primero las kcal, luego proteina y grasa (la grasa sale de las kcal
    YA resueltas) y los carbos se quedan con lo que sobra. Si el coach fija los
    cuatro, salen tal cual aunque no sumen exacto: es su decision.
    """
    o = overrides or Overrides()

    if o.kcal is not None:
        kcal = o.kcal
    else:
        training = TRAINING_MET * body.weight_kg * TRAINING_HOURS if training_day else 0.0
        # Un ritmo semanal fijado por el coach manda sobre el ajuste de la fase.
        goal = (
            PHASE_KCAL[phase] if weekly_rate_kg is None else weekly_rate_kg * KCAL_PER_WEEKLY_KG
        )
        kcal = round(rest_tdee(body) + training + extra_kcal + goal)

    protein = o.protein_g
    if protein is None:
        protein = round(PROTEIN_G_PER_KG[phase] * body.weight_kg)
    fat = o.fat_g if o.fat_g is not None else round(FAT_SHARE * kcal / 9)
    carbs = o.carbs_g
    if carbs is None:
        carbs = max(0, round((kcal - 4 * protein - 9 * fat) / 4))

    return Targets(kcal=kcal, protein_g=protein, carbs_g=carbs, fat_g=fat)


def water_goal_ml(weight_kg: float) -> int:
    """Meta de agua del día, en ml."""
    return round(WATER_ML_PER_KG * weight_kg / 50) * 50
