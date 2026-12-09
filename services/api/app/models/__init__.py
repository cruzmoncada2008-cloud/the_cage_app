"""Todos los modelos, importados en un solo sitio.

Alembic necesita que TODAS las clases esten importadas antes de mirar
`Base.metadata`, o la autogeneracion creera que las tablas que faltan sobran y
escribira un `drop_table`. Por eso este archivo importa todo y lo reexporta:
`migrations/env.py` solo tiene que importar este modulo.
"""

from app.db.base import Base
from app.models.logging import (
    ExerciseFeedback,
    SessionExercise,
    SetLog,
    TrainingSession,
)
from app.models.nutrition import (
    ActivityLog,
    AthleteBody,
    BodyWeight,
    FastingSession,
    Food,
    FoodSource,
    MealEntry,
    MealSlot,
    NutritionPlan,
    WaterIntake,
)
from app.models.training import (
    DEFAULT_REST_SECONDS,
    ExerciseCatalog,
    Mesocycle,
    MesocycleDay,
    MesocycleExercise,
    MesocycleStatus,
    OneRepMax,
    OneRepMaxSource,
    Prescription,
    Technique,
    TrainingGoal,
)
from app.models.user import (
    CoachAthlete,
    Membership,
    RefreshToken,
    User,
    UserRole,
)

__all__ = [
    "DEFAULT_REST_SECONDS",
    "ActivityLog",
    "AthleteBody",
    "BodyWeight",
    "Base",
    "CoachAthlete",
    "ExerciseCatalog",
    "ExerciseFeedback",
    "FastingSession",
    "Food",
    "FoodSource",
    "MealEntry",
    "MealSlot",
    "Membership",
    "Mesocycle",
    "MesocycleDay",
    "MesocycleExercise",
    "MesocycleStatus",
    "NutritionPlan",
    "OneRepMax",
    "OneRepMaxSource",
    "Prescription",
    "RefreshToken",
    "SessionExercise",
    "SetLog",
    "Technique",
    "TrainingGoal",
    "TrainingSession",
    "User",
    "UserRole",
    "WaterIntake",
]
