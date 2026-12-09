"""Tablas de nutricion: cuerpo, peso, plan del coach, alimentos y comidas.

Dos reglas que explican casi todo lo que hay aqui:

1. **El historial no se reescribe.** Una comida guarda una COPIA del nombre y
   de las macros calculadas el dia que se registro. Si el coach corrige luego
   las kcal del arroz, lo que el atleta comio el martes sigue diciendo lo que
   decia. Por lo mismo, un alimento nunca se borra de verdad (`deleted_at`), y
   la FK de las comidas es RESTRICT para que la base lo impida.

2. **Idempotencia por `client_id`**, como en `set_logs`: el telefono genera el
   id, y reenviar la misma comida desde la cola no la duplica.
"""

from __future__ import annotations

import unicodedata
import uuid
from datetime import date, datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, new_uuid
from app.domain.nutrition import ActivityLevel, Phase, Sex
from app.models._helpers import enum_check
from app.models.user import User


class FoodSource(StrEnum):
    #: Tabla de Composicion de Alimentos de Centroamerica. Solo lectura.
    INCAP = "incap"
    #: Lo que agrega un coach: platos tipicos, productos de la zona.
    CUSTOM = "custom"
    #: Importado de Open Food Facts por su código de barras. Solo lectura.
    OFF = "off"


class MealSlot(StrEnum):
    DESAYUNO = "desayuno"
    ALMUERZO = "almuerzo"
    CENA = "cena"
    MERIENDA = "merienda"


def normalize_name(s: str) -> str:
    """Minusculas, sin tildes y sin espacios de mas. Para buscar.

    El movil aplica la misma regla (`apps/mobile/src/lib/nutrition.ts`): si
    cambia una, cambia la otra, o "platano" dejara de encontrar "Plátano".
    """
    decomposed = unicodedata.normalize("NFD", s.lower())
    plain = "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
    return " ".join(plain.split())


class AthleteBody(Base, TimestampMixin):
    """Lo que hace falta para calcular el gasto. Uno por atleta."""

    __tablename__ = "athlete_bodies"
    __table_args__ = (
        enum_check("sex", Sex, "sexo_valido"),
        enum_check("activity_level", ActivityLevel, "actividad_valida"),
        CheckConstraint("height_cm BETWEEN 100 AND 250", name="altura_valida"),
    )

    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    sex: Mapped[str] = mapped_column(String(1), nullable=False)
    birthdate: Mapped[date] = mapped_column(Date, nullable=False)
    height_cm: Mapped[float] = mapped_column(Float, nullable=False)
    activity_level: Mapped[str] = mapped_column(String(12), nullable=False)


class BodyWeight(Base, TimestampMixin):
    __tablename__ = "body_weights"
    __table_args__ = (CheckConstraint("kg BETWEEN 20 AND 400", name="peso_valido"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    client_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    measured_on: Mapped[date] = mapped_column(Date, nullable=False)
    kg: Mapped[float] = mapped_column(Float, nullable=False)


class NutritionPlan(Base, TimestampMixin):
    """La fase y lo que el coach fija a mano. NULL = lo calcula el motor."""

    __tablename__ = "nutrition_plans"
    __table_args__ = (
        enum_check("phase", Phase, "fase_valida"),
        CheckConstraint(
            "target_weight_kg IS NULL OR target_weight_kg BETWEEN 20 AND 400",
            name="peso_objetivo_valido",
        ),
        CheckConstraint(
            "weekly_rate_kg IS NULL OR weekly_rate_kg BETWEEN -1 AND 1",
            name="ritmo_valido",
        ),
        *(
            CheckConstraint(f"{col} IS NULL OR {col} >= 0", name=f"{col}_no_negativo")
            for col in (
                "training_kcal",
                "training_protein_g",
                "training_carbs_g",
                "training_fat_g",
                "rest_kcal",
                "rest_protein_g",
                "rest_carbs_g",
                "rest_fat_g",
            )
        ),
    )

    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    phase: Mapped[str] = mapped_column(String(12), nullable=False, default=Phase.MANTENER.value)
    training_kcal: Mapped[int | None] = mapped_column(Integer, nullable=True)
    training_protein_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    training_carbs_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    training_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rest_kcal: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rest_protein_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rest_carbs_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rest_fat_g: Mapped[int | None] = mapped_column(Integer, nullable=True)
    #: El peso al que se apunta. Solo informativo: lo que mueve las kcal es el ritmo.
    target_weight_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    #: kg por semana (negativo = bajar). Si está, manda sobre el ajuste de la fase.
    weekly_rate_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    set_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class Food(Base, TimestampMixin):
    """Un alimento del catalogo del gym. Valores por 100 g."""

    __tablename__ = "foods"
    __table_args__ = (
        enum_check("source", FoodSource, "origen_valido"),
        UniqueConstraint("source", "source_code"),
        CheckConstraint(
            "kcal >= 0 AND protein_g >= 0 AND carbs_g >= 0 AND fat_g >= 0",
            name="macros_no_negativas",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    name_norm: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(8), nullable=False)
    #: El codigo del INCAP. NULL en los `custom`.
    source_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    kcal: Mapped[float] = mapped_column(Float, nullable=False)
    protein_g: Mapped[float] = mapped_column(Float, nullable=False)
    carbs_g: Mapped[float] = mapped_column(Float, nullable=False)
    fat_g: Mapped[float] = mapped_column(Float, nullable=False)
    #: Micronutrientes. None = sin dato (no es lo mismo que 0).
    fiber_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    calcium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    iron_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_c_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    sodium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    #: `[{"label": "1 taza", "grams": 180}, ...]`
    portions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MealEntry(Base, TimestampMixin):
    """Una comida registrada. Lleva la copia de sus macros (ver docstring)."""

    __tablename__ = "meal_entries"
    __table_args__ = (
        enum_check("meal", MealSlot, "momento_valido"),
        CheckConstraint("grams > 0", name="gramos_positivos"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    client_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    #: La fecha LOCAL del telefono al registrarla, no la del servidor.
    eaten_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    meal: Mapped[str] = mapped_column(String(10), nullable=False)
    food_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("foods.id", ondelete="RESTRICT"), nullable=False
    )
    grams: Mapped[float] = mapped_column(Float, nullable=False)
    food_name: Mapped[str] = mapped_column(String(120), nullable=False)
    kcal: Mapped[float] = mapped_column(Float, nullable=False)
    protein_g: Mapped[float] = mapped_column(Float, nullable=False)
    carbs_g: Mapped[float] = mapped_column(Float, nullable=False)
    fat_g: Mapped[float] = mapped_column(Float, nullable=False)
    #: Micronutrientes. None = sin dato (no es lo mismo que 0).
    fiber_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    calcium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    iron_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    vitamin_c_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    sodium_mg: Mapped[float | None] = mapped_column(Float, nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    athlete: Mapped[User] = relationship()
    food: Mapped[Food] = relationship()


class WaterIntake(Base, TimestampMixin):
    """Un vaso (o lo que sea) de agua. Se borra de forma suave para poder deshacer."""

    __tablename__ = "water_intakes"
    __table_args__ = (CheckConstraint("ml BETWEEN 1 AND 3000", name="ml_valido"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    client_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    day: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    ml: Mapped[int] = mapped_column(Integer, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ActivityLog(Base, TimestampMixin):
    """Una actividad fuera del gym. Guarda las kcal calculadas el día que se
    apuntó (como las comidas): cambiar de peso no reescribe el historial."""

    __tablename__ = "activity_logs"
    __table_args__ = (CheckConstraint("minutes BETWEEN 1 AND 600", name="minutos_validos"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    client_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    day: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    #: Código de `app/domain/activities.py`.
    activity: Mapped[str] = mapped_column(String(30), nullable=False)
    minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    kcal: Mapped[int] = mapped_column(Integer, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class FastingSession(Base, TimestampMixin):
    """Un ayuno: empieza, y termina cuando el atleta lo corta (o nunca, si sigue)."""

    __tablename__ = "fasting_sessions"
    __table_args__ = (
        CheckConstraint("goal_hours BETWEEN 1 AND 72", name="meta_valida"),
        CheckConstraint(
            "ended_at IS NULL OR ended_at >= started_at", name="fin_despues_de_inicio"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=new_uuid)
    client_id: Mapped[str] = mapped_column(String(36), unique=True, nullable=False)
    athlete_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    goal_hours: Mapped[int] = mapped_column(Integer, nullable=False)


#: Los micronutrientes que se guardan, igual en `Food` (por 100 g) y en `MealEntry`.
MICROS = ("fiber_g", "calcium_mg", "iron_mg", "vitamin_c_mg", "sodium_mg")
