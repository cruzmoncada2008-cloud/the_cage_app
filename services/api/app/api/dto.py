"""Modelos de entrada y salida de la API.

Separados de `app/models/` (las tablas) y de `app/domain/schemas.py` (el motor)
a proposito. Si la API devolviera las tablas directamente, cualquier columna
nueva se publicaria sola —incluido `password_hash`— y cada cambio de esquema
seria un cambio de contrato.

Todo sale en **camelCase**, que es lo que consume el cliente de TypeScript sin
traduccion. Se acepta cualquiera de las dos formas en la entrada.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.core.security import MIN_PASSWORD_LENGTH
from app.domain.nutrition import ActivityLevel, Phase, Sex
from app.domain.schemas import Aggressiveness, Exercise, Feedback, MuscleGroup
from app.models.training import Technique, TrainingGoal


def _camel(snake: str) -> str:
    head, *rest = snake.split("_")
    return head + "".join(w.capitalize() for w in rest)


class ApiModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=_camel,
        populate_by_name=True,
        from_attributes=True,
    )


# ── Autenticacion ────────────────────────────────────────────────────────────


class RegisterRequest(ApiModel):
    email: EmailStr
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=256)
    display_name: str = Field(min_length=1, max_length=120)
    role: str = Field(pattern="^(coach|athlete)$")

    @field_validator("email")
    @classmethod
    def _minusculas(cls, v: str) -> str:
        """La base tiene un CHECK que lo exige; normalizar aqui evita un 500."""
        return v.lower()


class LoginRequest(ApiModel):
    email: EmailStr
    password: str = Field(max_length=256)

    @field_validator("email")
    @classmethod
    def _minusculas(cls, v: str) -> str:
        return v.lower()


class RefreshRequest(ApiModel):
    refresh_token: str


class TokenPair(ApiModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_at: datetime


class UserOut(ApiModel):
    id: uuid.UUID
    email: str
    display_name: str
    role: str
    #: True mientras arrastre la contrasena provisional del admin.
    must_change_password: bool = False
    #: Ultimo dia pagado. None para coach y admin, que no caducan.
    access_ends_on: date | None = None
    #: Dias que quedan, incluido hoy. None si el rol no caduca.
    days_left: int | None = None
    #: True cuando toca enseñarle el aviso de renovacion en la app.
    renewal_warning: bool = False


class ChangePasswordRequest(ApiModel):
    current_password: str = Field(max_length=256)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=256)


# ── Cartera del coach ────────────────────────────────────────────────────────


class LinkAthleteRequest(ApiModel):
    """El coach da de alta a un atleta que ya tiene cuenta, por su email."""

    email: EmailStr

    @field_validator("email")
    @classmethod
    def _minusculas(cls, v: str) -> str:
        return v.lower()


# ── Catalogo ─────────────────────────────────────────────────────────────────


class ExerciseCatalogIn(ApiModel):
    name: str = Field(min_length=1, max_length=120)
    muscle: MuscleGroup
    equipment: str = Field(min_length=1, max_length=60)
    rep_lo: int = Field(ge=1, le=100)
    rep_hi: int = Field(ge=1, le=100)
    target_rir: int = Field(ge=0, le=10)
    load_increment_kg: float = Field(gt=0, le=50)


class ExerciseVariantIn(ApiModel):
    """Como se comporta un ejercicio frente a su movimiento de competicion.

    Se manda entero: un campo en null (o la curva en 1) lo devuelve a "como la
    competicion".
    """

    #: Curva de reps del 1RM estimado. 1 = la de competicion; > 1 = cada rep
    #: cuesta mas (pausa larga, tempo).
    rep_curve: float = Field(default=1.0, ge=0.5, le=2)
    #: El movimiento de competicion del que es variante.
    variant_of_id: uuid.UUID | None = None
    #: 1RM de la variante / 1RM de competicion (0.95 = un 95 %).
    variant_ratio: float | None = Field(default=None, ge=0.5, le=1.5)


class ExerciseCatalogOut(ExerciseCatalogIn, ExerciseVariantIn):
    id: uuid.UUID


# ── Mesociclos ───────────────────────────────────────────────────────────────


class BackoffIn(ApiModel):
    """Back-offs detras del top set. Solo basicos: lo exige la API, no esto.

    Carga fija, en kilos O en % del 1RM, independiente de lo que salga el top.
    Todo null = sin back-off.
    """

    backoff_sets: int | None = Field(default=None, ge=1, le=20)
    backoff_reps: int | None = Field(default=None, ge=1, le=100)
    backoff_load_kg: float | None = Field(default=None, gt=0, le=1000)
    backoff_load_percent: float | None = Field(default=None, ge=30, le=110)

    @property
    def has_backoff(self) -> bool:
        return self.backoff_sets is not None

    @model_validator(mode="after")
    def _backoff_entero(self) -> BackoffIn:
        cargas = (self.backoff_load_kg is not None) + (self.backoff_load_percent is not None)
        if cargas == 2:
            raise ValueError("Fija el back-off en kilos o en porcentaje del 1RM, no los dos")
        campos = (self.backoff_sets is not None, self.backoff_reps is not None, cargas == 1)
        if any(campos) and not all(campos):
            raise ValueError("El back-off lleva sets, reps y carga, o nada")
        return self


#: (rondas, cantidad) admitidas por tecnica. La cantidad son segundos de pausa,
#: % de bajada o reps por mini-serie segun la tecnica: ver `Technique`.
TECHNIQUE_LIMITS: dict[Technique, tuple[tuple[int, int], tuple[int, int]]] = {
    Technique.REST_PAUSE: ((1, 5), (5, 60)),
    Technique.DROP_SET: ((1, 4), (5, 50)),
    Technique.MYO_REPS: ((1, 6), (1, 15)),
}


class TechniqueIn(ApiModel):
    """Tecnica de intensidad del ultimo set. Opcional: todo null = sin tecnica."""

    technique: Technique | None = None
    technique_rounds: int | None = None
    technique_amount: int | None = None

    @model_validator(mode="after")
    def _tecnica_entera(self) -> TechniqueIn:
        if self.technique is None:
            if self.technique_rounds is not None or self.technique_amount is not None:
                raise ValueError("Sin tecnica no hay rondas ni cantidad que fijar")
            return self
        if self.technique_rounds is None or self.technique_amount is None:
            raise ValueError("La tecnica lleva rondas y cantidad")
        (r_lo, r_hi), (a_lo, a_hi) = TECHNIQUE_LIMITS[self.technique]
        if not r_lo <= self.technique_rounds <= r_hi:
            raise ValueError(f"Las rondas van de {r_lo} a {r_hi}")
        if not a_lo <= self.technique_amount <= a_hi:
            raise ValueError(f"La cantidad va de {a_lo} a {a_hi}")
        return self


class WeekLoadIn(BackoffIn):
    """Una fila del paso 4 opcional: la carga de UNA semana de UN ejercicio.

    Se guarda como una `Prescription` de esa semana. Es la misma regla de
    `PrescriptionIn`: kilos o porcentaje, nunca los dos.
    """

    week_number: int = Field(ge=1, le=24)
    load_kg: float | None = Field(default=None, gt=0, le=1000)
    load_percent: float | None = Field(default=None, ge=30, le=110)
    sets: int | None = Field(default=None, ge=1, le=20)
    rep_lo: int | None = Field(default=None, ge=1, le=100)
    rep_hi: int | None = Field(default=None, ge=1, le=100)
    target_rir: int | None = Field(default=None, ge=0, le=10)

    @model_validator(mode="after")
    def _carga_o_porcentaje(self) -> WeekLoadIn:
        if self.load_kg is not None and self.load_percent is not None:
            raise ValueError("Fija la carga en kilos o en porcentaje del 1RM, no los dos")
        return self


class MesocycleDayIn(ApiModel):
    """El nombre opcional de un dia ("Empuje"). Sin nombre no se manda nada."""

    day_number: int = Field(ge=1, le=7)
    name: str = Field(min_length=1, max_length=40)


class MesocycleDayOut(ApiModel):
    day_number: int
    name: str


class MesocycleExerciseIn(ApiModel):
    catalog_id: uuid.UUID
    #: Dia de la semana al que va. El tope contra `daysPerWeek` lo valida el
    #: endpoint: aqui solo se sabe el maximo absoluto.
    day_number: int = Field(default=1, ge=1, le=7)
    rep_lo: int = Field(ge=1, le=100)
    rep_hi: int = Field(ge=1, le=100)
    target_rir: int = Field(ge=0, le=10)
    load_increment_kg: float = Field(gt=0, le=50)
    #: Punto de partida de la semana 1. Sin el (None) no hay ningun peso del
    #: que arrancar hasta que se registre uno real; ver el docstring de
    #: `app.models.training.MesocycleExercise.starting_load_kg`.
    starting_load_kg: float | None = Field(default=None, gt=0, le=1000)
    starting_reps: int = Field(ge=1, le=100)
    starting_sets: int = Field(ge=1, le=20)
    #: Carga semana a semana del paso 4 opcional. Cada fila se guarda como una
    #: `Prescription` de esa semana. Para un BASICO, el servidor exige que
    #: aqui haya carga (kg o %) en TODAS las semanas del bloque.
    weeks: list[WeekLoadIn] = Field(default_factory=list, max_length=24)


class MesocycleIn(ApiModel):
    athlete_id: uuid.UUID
    name: str = Field(min_length=1, max_length=120)
    total_weeks: int = Field(default=6, ge=2, le=24)
    aggressiveness: Aggressiveness = Aggressiveness.MEDIUM
    goal: TrainingGoal = TrainingGoal.HYPERTROPHY
    days_per_week: int = Field(default=1, ge=1, le=7)
    days: list[MesocycleDayIn] = Field(default_factory=list, max_length=7)
    exercises: list[MesocycleExerciseIn] = Field(min_length=1, max_length=40)


class DayExerciseIn(ApiModel):
    """Donde queda un ejercicio del mesociclo tras editar el reparto."""

    exercise_id: uuid.UUID
    day_number: int = Field(ge=1, le=7)
    position: int = Field(ge=0, le=100)


class MesocycleDaysIn(ApiModel):
    """Cuerpo de `PUT /mesocycles/{id}/days`.

    `days` son TODOS los nombres que debe haber al terminar (un dia que no
    aparezca se queda sin nombre). `exercises` solo lista los que se mueven:
    los que no aparezcan conservan su dia y su posicion.
    """

    days_per_week: int = Field(ge=1, le=7)
    days: list[MesocycleDayIn] = Field(default_factory=list, max_length=7)
    exercises: list[DayExerciseIn] = Field(default_factory=list, max_length=40)


class PrescriptionIn(BackoffIn, TechniqueIn):
    """Lo que el coach fija a mano. null = lo decide el motor."""

    #: None = para todo el bloque. N = solo para la semana N.
    week_number: int | None = Field(default=None, ge=1, le=24)
    sets: int | None = Field(default=None, ge=1, le=20)
    load_kg: float | None = Field(default=None, gt=0, le=1000)
    #: Porcentaje del 1RM vigente. Mutuamente excluyente con `load_kg`: kilos
    #: fijos y porcentaje son dos formas de decir lo mismo, nunca las dos.
    load_percent: float | None = Field(default=None, ge=30, le=110)
    rep_lo: int | None = Field(default=None, ge=1, le=100)
    rep_hi: int | None = Field(default=None, ge=1, le=100)
    target_rir: int | None = Field(default=None, ge=0, le=10)
    rest_seconds: int = Field(default=150, gt=0, le=900)
    #: Reps de cada serie, `[lo, hi]` por serie ("2x6 + 1x8" = [[6,6],[6,6],
    #: [8,8]]). Con esquema, `sets` y el rango salen de el. null = hereda el de
    #: la base; `[]` = esta semana sin esquema.
    set_reps: list[tuple[int, int]] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def _carga_o_porcentaje(self) -> PrescriptionIn:
        if self.load_kg is not None and self.load_percent is not None:
            raise ValueError("Fija la carga en kilos o en porcentaje del 1RM, no los dos")
        for lo, hi in self.set_reps or []:
            if not 1 <= lo <= hi <= 100:
                raise ValueError("Cada serie va de 1 a 100 reps, con el tope >= el suelo")
        return self


class PrescriptionOut(PrescriptionIn):
    mesocycle_exercise_id: uuid.UUID
    #: La marca vigente usada para resolver el porcentaje, o null si no hay
    #: (o si esta fila no usa porcentaje).
    one_rm_kg: float | None = None
    #: True cuando hay `load_percent` pero el atleta no tiene marca de ese
    #: ejercicio: la celda no se puede resolver a kilos todavia.
    needs_one_rm: bool = False
    backoff_needs_one_rm: bool = False


class MesocycleExerciseOut(ApiModel):
    id: uuid.UUID
    day_number: int
    position: int
    name: str
    muscle: str
    equipment: str
    rep_lo: int
    rep_hi: int
    target_rir: int
    load_increment_kg: float
    #: Punto de partida de la semana 1. Viaja al cliente porque el movil usa el
    #: MISMO motor para dibujar la proyeccion del mesociclo sin pedir nada mas.
    #: null cuando todavia no hay ningun peso: el accesorio se dejo libre.
    starting_load_kg: float | None
    starting_reps: int
    starting_sets: int
    prescription: PrescriptionOut | None


class MesocycleSummaryOut(ApiModel):
    """Una fila de la lista de mesociclos. Sin los ejercicios."""

    id: uuid.UUID
    athlete_id: uuid.UUID
    athlete_name: str
    name: str
    total_weeks: int
    current_week_index: int
    aggressiveness: str
    goal: str
    status: str
    exercise_count: int
    days_per_week: int
    days: list[MesocycleDayOut]


class MesocycleOut(ApiModel):
    id: uuid.UUID
    athlete_id: uuid.UUID
    coach_id: uuid.UUID
    name: str
    total_weeks: int
    current_week_index: int
    aggressiveness: str
    goal: str
    status: str
    days_per_week: int
    #: La ultima semana es el deload. False en los bloques de un programa por fases.
    final_deload: bool
    #: Semana de deload a mitad de bloque (1-based). None = ninguna.
    deload_week: int | None = None
    days: list[MesocycleDayOut]
    exercises: list[MesocycleExerciseOut]


# ── Sesiones ─────────────────────────────────────────────────────────────────


class SessionCreate(ApiModel):
    week_number: int = Field(ge=1, le=24)
    day_number: int = Field(ge=1, le=7)
    #: Opcional: si no viene, se rellena con el nombre del dia o "Dia N". Si
    #: viene, gana (compatibilidad con clientes que lo mandaban a mano).
    day_label: str | None = Field(default=None, min_length=1, max_length=60)


class PlannedSetOut(ApiModel):
    index: int
    #: null cuando el ejercicio no tiene ningun peso todavia: el set sale en
    #: blanco y el atleta escribe el suyo, sin marcador inventado.
    target_weight_kg: float | None
    target_reps: int | None
    why: str
    logged_weight_kg: float | None
    logged_reps: str | None
    logged_rpe: str | None
    done: bool
    #: True en las series que vienen detras del top set.
    backoff: bool = False
    #: Las partes despues de la primera en un set con tecnica: "4+3".
    logged_sub_sets: str | None = None
    #: El peso escrito como texto ("banda verde").
    logged_load_note: str | None = None
    #: Motivo si el set no se hizo.
    skip_reason: str | None = None
    #: Cuando lo marco el atleta: con esto se estima cuanto duro la sesion.
    logged_at: datetime | None = None
    #: Rango de ESTA serie cuando el coach pauto reps distintas por serie
    #: ("2x6 + 1x8"). null = vale el rango del ejercicio.
    rep_lo: int | None = None
    rep_hi: int | None = None


class SessionExerciseOut(ApiModel):
    id: uuid.UUID
    position: int
    name: str
    muscle: str
    equipment: str
    #: RIR de ESTA semana: lo del coach, el del ejercicio, o el del deload.
    target_rir: int
    #: Nota fija del coach para el ejercicio, o null.
    note: str | None = None
    #: Tecnica del ULTIMO set, congelada. null = sin tecnica.
    technique: Technique | None = None
    technique_rounds: int | None = None
    technique_amount: int | None = None
    #: null en la primera sesion de un ejercicio sin arranque: nadie ha dado
    #: todavia un peso real. El atleta lo escribe el mismo en la sesion.
    planned_load_kg: float | None
    planned_sets: int
    #: Rango de reps de ESTA semana. Solo viaja cuando no hay peso
    #: (`planned_load_kg` null): ahi las series salen sin `target_reps` y esto
    #: es lo unico que le dice al atleta cuantas reps tocan.
    rep_lo: int | None = None
    rep_hi: int | None = None
    #: Back-offs congelados, en kilos. null = sin back-off.
    backoff_sets: int | None = None
    backoff_reps: int | None = None
    backoff_load_kg: float | None = None
    rest_seconds: int
    policy_version: str
    why: str
    sets: list[PlannedSetOut]

    #: El ejercicio tal como lo entiende el motor, incluido lo que hizo la vez
    #: anterior.
    #:
    #: Viaja para que el movil pueda enseñarle al atleta el EFECTO de su
    #: feedback antes de enviarlo: "esto subiria la carga a 65 kg". Ese calculo
    #: tiene que ser instantaneo y funcionar sin cobertura, asi que lo hace el
    #: cliente con el mismo motor. Lo que se persiste sigue saliendo de aqui.
    #:
    #: null junto con `plannedLoadKg` null: sin ningun peso previo el motor no
    #: tiene de donde partir, asi que tampoco hay preview local que calcular.
    exercise: Exercise | None


class SessionOut(ApiModel):
    id: uuid.UUID
    mesocycle_id: uuid.UUID
    week_number: int
    day_number: int
    day_label: str
    is_deload: bool
    started_at: datetime | None
    completed_at: datetime | None
    exercises: list[SessionExerciseOut]


class NextUpOut(ApiModel):
    """Lo que le toca entrenar al atleta. Lo calcula el servidor, nunca el cliente."""

    week_number: int
    day_number: int
    #: null si el coach no le puso nombre al dia: la app pinta "Dia N".
    day_name: str | None


class CurrentSessionOut(ApiModel):
    """La sesion abierta y, si no hay ninguna, cual toca abrir."""

    session: SessionOut | None
    next: NextUpOut | None
    #: True si el atleta tiene mesociclo y ya hizo todos sus dias. Distingue
    #: "bloque terminado" de "sin mesociclo", que ambos llegan con next null.
    finished: bool = False


class SetLogIn(ApiModel):
    """Un set registrado por el atleta.

    `clientId` lo genera el telefono y es la clave de idempotencia: reenviar el
    mismo set actualiza la fila en vez de crear otra.
    """

    client_id: str = Field(min_length=8, max_length=36)
    session_exercise_id: uuid.UUID
    index: int = Field(ge=0, le=50)
    weight_kg: float | None = Field(default=None, ge=0, le=1000)
    reps: str | None = Field(default=None, max_length=16)
    rpe: str | None = Field(default=None, max_length=16)
    sub_sets: str | None = Field(default=None, max_length=32)
    #: El peso escrito como texto ("banda verde"), con `weight_kg` en null.
    load_note: str | None = Field(default=None, max_length=60)
    done: bool = False
    logged_at: datetime | None = None
    #: El set no se hizo, y por que. Obligatorio no vacio; incompatible con `done`.
    skip_reason: str | None = Field(default=None, min_length=1, max_length=200)

    @model_validator(mode="after")
    def _saltado_no_hecho(self) -> SetLogIn:
        if self.load_note is not None:
            self.load_note = self.load_note.strip() or None
            if self.load_note is not None:
                self.weight_kg = None
        if self.skip_reason is not None:
            self.skip_reason = self.skip_reason.strip()
            if not self.skip_reason:
                raise ValueError("El motivo no puede ir vacio")
            if self.done:
                raise ValueError("Un set no puede estar hecho y saltado a la vez")
        return self


class SetLogBatch(ApiModel):
    """Lo que vacia la cola de sincronizacion del telefono."""

    sets: list[SetLogIn] = Field(min_length=1, max_length=200)


class SyncResult(ApiModel):
    accepted: int
    #: clientId que ya existian y se actualizaron en vez de duplicarse.
    updated: list[str]


class FeedbackIn(ApiModel):
    session_exercise_id: uuid.UUID
    feedback: Feedback


class ExerciseNoteIn(ApiModel):
    """La nota fija del coach. Vacia o solo espacios es lo mismo que null."""

    note: str | None = Field(default=None, max_length=280)


class HistorySetOut(ApiModel):
    weight_kg: float | None
    reps: str | None
    sub_sets: str | None = None
    load_note: str | None = None


class HistoryEntryOut(ApiModel):
    """Una vez anterior que el atleta hizo este ejercicio, ya cerrada."""

    session_id: uuid.UUID
    completed_at: datetime
    week_number: int
    is_deload: bool
    #: True si fue en otro bloque: el historial cruza mesociclos.
    other_block: bool
    target_rir: int
    #: Solo los sets marcados como hechos, en orden.
    sets: list[HistorySetOut]
    feedback: Feedback | None


# ── Panel del coach ──────────────────────────────────────────────────────────


class AlertOut(ApiModel):
    kind: str
    severity: str
    #: Ejercicio al que se refiere. Vacio si es del mesociclo entero.
    subject: str
    text: str
    suggestion: str


class SessionSummaryOut(ApiModel):
    id: uuid.UUID
    week_number: int
    day_label: str
    is_deload: bool
    completed_at: datetime | None
    #: "Completa" | "Parcial" | "Perdida". Lo que pintaba el prototipo.
    status: str
    sets_done: int
    #: Suma de peso x reps de los sets marcados, en kg.
    tonnage_kg: float


class AthleteSummaryOut(ApiModel):
    """La tarjeta del atleta en el panel del coach.

    Reemplaza a `CLIENTS` de `apps/mobile/src/data/clients.ts`, que eran datos
    del prototipo escritos a mano.
    """

    athlete: UserOut
    mesocycle_id: uuid.UUID | None
    mesocycle_name: str | None
    current_week: int | None
    total_weeks: int | None
    #: La ultima semana del bloque es el deload.
    final_deload: bool = True
    #: Semana de deload a mitad de bloque (1-based). None = ninguna.
    deload_week: int | None = None

    #: Progreso del bloque, 0-100.
    progress: int
    #: Sesiones completadas / generadas, 0-100. None si no hay ninguna.
    adherence: int | None
    alerts: list[AlertOut]
    sessions: list[SessionSummaryOut]


class AthleteCardOut(ApiModel):
    """Una fila de la lista de clientes.

    Deliberadamente mas ligera que AthleteSummaryOut: la lista no necesita el
    historico de sesiones, y pedirlo para diez atletas serian diez consultas y
    un payload que el telefono descarta. El detalle se pide al abrir la ficha.
    """

    athlete: UserOut
    mesocycle_id: uuid.UUID | None
    mesocycle_name: str | None
    current_week: int | None
    total_weeks: int | None
    progress: int
    adherence: int | None
    alert_count: int
    #: La alerta mas urgente, para pintarla sin abrir la ficha.
    top_alert: AlertOut | None


class CoachOverviewOut(ApiModel):
    """Las cifras de cabecera del panel."""

    athletes: int
    sessions_last_7_days: int
    open_alerts: int


# ── Administracion ───────────────────────────────────────────────────────────


class CreateCoachRequest(ApiModel):
    """Alta de un entrenador. Sin fechas: su acceso no caduca."""

    email: EmailStr
    display_name: str = Field(min_length=1, max_length=120)

    @field_validator("email")
    @classmethod
    def _minusculas(cls, v: str) -> str:
        return v.lower()


class CreateAthleteRequest(ApiModel):
    """Alta de un atleta, con su primer periodo pagado y su entrenador."""

    email: EmailStr
    display_name: str = Field(min_length=1, max_length=120)
    coach_id: uuid.UUID
    months: int = Field(default=1, ge=1, le=24)
    note: str = Field(default="", max_length=280)

    @field_validator("email")
    @classmethod
    def _minusculas(cls, v: str) -> str:
        return v.lower()


class RenewRequest(ApiModel):
    months: int = Field(default=1, ge=1, le=24)
    note: str = Field(default="", max_length=280)


class CreatedUserOut(ApiModel):
    """Respuesta del alta. La contrasena provisional aparece UNA sola vez.

    No se guarda en claro en ningun sitio: si se pierde, se regenera. Es lo que
    permite que el admin deje de conocerla en cuanto el usuario entra y la
    cambia.
    """

    user: UserOut
    temporary_password: str


class MembershipOut(ApiModel):
    id: uuid.UUID
    starts_on: date
    ends_on: date
    note: str


class AdminUserRow(ApiModel):
    """Una fila de la tabla del panel."""

    id: uuid.UUID
    email: str
    display_name: str
    role: str
    is_active: bool
    must_change_password: bool
    coach_name: str | None
    access_ends_on: date | None
    days_left: int | None
    #: "activo" | "por vencer" | "vencido" | "sin acceso" | "no caduca"
    status: str


# ── La rejilla del plan ──────────────────────────────────────────────────────


class PlanCellOut(ApiModel):
    """Lo que hara un ejercicio en una semana concreta.

    Los `*_overridden` son lo que hace util a esta pantalla: sin ellos, el
    coach no puede distinguir un numero que puso el de uno que calculo el
    motor, y no sabria que esta a punto de pisar.
    """

    week_number: int
    is_deload: bool
    sets: int
    #: null cuando la semana esta pautada por % y el atleta todavia no tiene
    #: marca de ese ejercicio: no hay peso que mostrar, solo una intencion.
    load_kg: float | None
    #: El % que fijo el coach para esta semana, si lo hizo.
    load_percent: float | None
    #: La marca usada para resolverlo, o null si no aplica.
    one_rm_kg: float | None
    #: True si hace falta una marca de 1RM que todavia no existe.
    needs_one_rm: bool
    rep_lo: int
    rep_hi: int
    #: Reps de cada serie si el coach no las pauto iguales. null = todas igual.
    set_reps: list[tuple[int, int]] | None = None
    target_rir: int
    rest_seconds: int

    #: Back-off pautado para la semana. null = sin back-off.
    backoff_sets: int | None = None
    backoff_reps: int | None = None
    backoff_load_kg: float | None = None
    backoff_load_percent: float | None = None
    backoff_needs_one_rm: bool = False

    #: Tecnica del ultimo set. null = sin tecnica (y siempre en el deload).
    technique: Technique | None = None
    technique_rounds: int | None = None
    technique_amount: int | None = None

    sets_overridden: bool
    load_overridden: bool
    reps_overridden: bool
    rir_overridden: bool

    @property
    def any_overridden(self) -> bool:
        return (
            self.sets_overridden
            or self.load_overridden
            or self.reps_overridden
            or self.rir_overridden
        )


class PlanRowOut(ApiModel):
    """Un ejercicio, con sus N semanas."""

    mesocycle_exercise_id: uuid.UUID
    day_number: int
    name: str
    muscle: str
    equipment: str
    note: str | None = None
    weeks: list[PlanCellOut]


class PlanGridOut(ApiModel):
    """El mesociclo entero como tabla: ejercicios x semanas.

    Se calcula en el SERVIDOR y no en el movil aunque el motor este en los dos
    sitios, porque proyectar necesita el historico real de cada semana, y eso
    solo lo tiene la base.
    """

    mesocycle_id: uuid.UUID
    name: str
    goal: str
    total_weeks: int
    current_week_index: int
    days_per_week: int
    days: list[MesocycleDayOut]
    #: Ordenadas por (dia, posicion): la app agrupa bajo un encabezado por dia.
    rows: list[PlanRowOut]


# ── Marcas de fuerza (1RM) ───────────────────────────────────────────────────


class OneRepMaxIn(ApiModel):
    """Una marca que el coach registra.

    `achievedOn` es el dia del TEST, no el de hoy: se apunta el lunes lo que
    paso el sabado. Por eso no tiene valor por defecto y hay que mandarlo.
    """

    exercise_id: uuid.UUID
    #: 600 kg es el techo del CHECK de la base. Por debajo de 20 casi siempre
    #: es un cero que falta, pero se deja pasar: hay atletas que empiezan con
    #: la barra vacia y no es asunto de la API decidirlo.
    value_kg: float = Field(gt=0, le=600)
    achieved_on: date
    source: str = Field(pattern="^(test|competicion|estimada)$")
    note: str | None = Field(default=None, max_length=200)


class ProgressPointOut(ApiModel):
    """El mejor set de una sesion en un ejercicio."""

    day: date
    e1rm_kg: float
    #: Solo variantes con ratio: el e1RM traducido a su movimiento de competicion.
    competition_e1rm_kg: float | None
    weight_kg: float
    reps: int


class ExerciseProgressOut(ApiModel):
    exercise_id: uuid.UUID
    name: str
    muscle: str
    #: Nombre del movimiento de competicion, si es una variante con ratio.
    variant_of: str | None
    #: De la sesion mas antigua a la mas nueva.
    points: list[ProgressPointOut]
    best_e1rm_kg: float


class WeekVolumeOut(ApiModel):
    #: El lunes de esa semana.
    week_start: date
    #: Sets hechos de verdad (los "no se hizo" no cuentan).
    hard_sets: int
    tonnage_kg: int
    sessions: int


class MuscleSetsOut(ApiModel):
    muscle: str
    sets: int


class ProgressOut(ApiModel):
    """Cuanto ha mejorado el atleta, en todos sus bloques."""

    exercises: list[ExerciseProgressOut]
    #: Las ultimas semanas, sin huecos: una semana sin entrenar sale en 0.
    weeks: list[WeekVolumeOut]
    #: Series por musculo de las ultimas 4 semanas, sin basicos.
    muscles: list[MuscleSetsOut]


class OneRepMaxOut(ApiModel):
    id: uuid.UUID
    exercise_id: uuid.UUID
    #: Para no obligar al movil a cruzar con el catalogo solo para pintarlo.
    exercise_name: str
    muscle: str
    value_kg: float
    achieved_on: date
    source: str
    note: str | None = None
    #: True si es la vigente de ese ejercicio. La calcula el servidor: es la
    #: mas reciente por fecha, y el cliente no deberia tener que deducirlo.
    current: bool = False


# ── Nutricion ────────────────────────────────────────────────────────────────


class BodyIn(ApiModel):
    """Lo que hace falta para calcular el gasto. Lo llena el atleta o su coach."""

    sex: Sex
    birthdate: date
    height_cm: float = Field(ge=100, le=250)
    #: Lo que se mueve FUERA del gym. El entreno ya se suma aparte.
    activity_level: ActivityLevel

    @field_validator("birthdate")
    @classmethod
    def _edad_posible(cls, v: date) -> date:
        """Entre 10 y 100 años. Un dedazo en el año (2096, 1896) daria una edad
        negativa o absurda, y de ahi metas de calorias negativas."""
        hoy = date.today()
        edad = hoy.year - v.year - ((hoy.month, hoy.day) < (v.month, v.day))
        if not 10 <= edad <= 100:
            raise ValueError("La fecha de nacimiento tiene que dar entre 10 y 100 años")
        return v


class BodyOut(BodyIn):
    pass


class WeightIn(ApiModel):
    #: Generado por el telefono: reenviar el mismo peso desde la cola no lo
    #: duplica.
    client_id: str = Field(min_length=1, max_length=36)
    measured_on: date
    kg: float = Field(ge=20, le=400)


class WeightOut(ApiModel):
    measured_on: date
    kg: float


class NutritionPlanIn(ApiModel):
    """La fase y lo que el coach fija a mano. Omitido o null = lo calcula la app."""

    phase: Phase = Phase.MANTENER
    training_kcal: int | None = Field(default=None, ge=0, le=10000)
    training_protein_g: int | None = Field(default=None, ge=0, le=1000)
    training_carbs_g: int | None = Field(default=None, ge=0, le=2000)
    training_fat_g: int | None = Field(default=None, ge=0, le=1000)
    rest_kcal: int | None = Field(default=None, ge=0, le=10000)
    rest_protein_g: int | None = Field(default=None, ge=0, le=1000)
    rest_carbs_g: int | None = Field(default=None, ge=0, le=2000)
    rest_fat_g: int | None = Field(default=None, ge=0, le=1000)
    #: Solo informativo: lo que mueve las kcal es el ritmo.
    target_weight_kg: float | None = Field(default=None, ge=20, le=400)
    #: kg por semana; negativo = bajar. Si está, manda sobre el ajuste de la fase.
    weekly_rate_kg: float | None = Field(default=None, ge=-1, le=1)


class NutritionPlanOut(NutritionPlanIn):
    pass


class PortionIO(ApiModel):
    """Una medida casera: "1 taza" = 180 g."""

    label: str = Field(min_length=1, max_length=40)
    grams: float = Field(gt=0, le=2000)


class FoodIn(ApiModel):
    """Un alimento. Los valores son por 100 g."""

    name: str = Field(min_length=1, max_length=120)
    kcal: float = Field(ge=0, le=900)
    protein_g: float = Field(ge=0, le=100)
    carbs_g: float = Field(ge=0, le=100)
    fat_g: float = Field(ge=0, le=100)
    portions: list[PortionIO] = Field(default_factory=list, max_length=6)


class FoodOut(FoodIn):
    id: uuid.UUID
    #: Para que el movil busque sin tildes con la misma regla que el servidor.
    name_norm: str
    source: str
    #: El código INCAP o el código de barras (Open Food Facts). None en los propios.
    source_code: str | None = None
    updated_at: datetime
    #: Por 100 g. None = sin dato.
    fiber_g: float | None = None
    calcium_mg: float | None = None
    iron_mg: float | None = None
    vitamin_c_mg: float | None = None
    sodium_mg: float | None = None
    #: Solo puede venir en true en una sincronizacion con `since`: es como el
    #: movil se entera de que tiene que quitarlo de su copia.
    deleted: bool = False


class FoodsSyncOut(ApiModel):
    foods: list[FoodOut]
    #: Lo que el movil manda como `since` la proxima vez.
    server_time: datetime


class MealIn(ApiModel):
    """Una comida, tal como la manda la cola del movil.

    Solo `foodId` y gramos: las macros las calcula el servidor desde el
    alimento, para que nadie mande numeros inventados.
    """

    client_id: str = Field(min_length=1, max_length=36)
    #: La fecha LOCAL del telefono.
    eaten_on: date
    meal: str = Field(pattern="^(desayuno|almuerzo|cena|merienda)$")
    food_id: uuid.UUID
    grams: float = Field(gt=0, le=5000)


class MealOut(ApiModel):
    client_id: str
    eaten_on: date
    meal: str
    food_id: uuid.UUID
    food_name: str
    grams: float
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


class MacrosOut(ApiModel):
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


class MicrosOut(ApiModel):
    """Lo que suman las comidas del día cuyo alimento tiene el dato."""

    fiber_g: float = 0
    calcium_mg: float = 0
    iron_mg: float = 0
    vitamin_c_mg: float = 0
    sodium_mg: float = 0
    #: Cuántas comidas del día traen micronutrientes: el total es "al menos".
    meals_with_data: int = 0


class WaterIn(ApiModel):
    client_id: str = Field(min_length=1, max_length=36)
    day: date
    ml: int = Field(ge=1, le=3000)


class WaterOut(WaterIn):
    pass


class ActivityCatalogOut(ApiModel):
    code: str
    name: str
    met: float


class ActivityIn(ApiModel):
    client_id: str = Field(min_length=1, max_length=36)
    day: date
    #: Código del catálogo (`GET /activities`).
    activity: str = Field(min_length=1, max_length=30)
    minutes: int = Field(ge=1, le=600)


class ActivityOut(ActivityIn):
    name: str
    #: Calculadas por el servidor con el último peso del atleta.
    kcal: int


class FastingIn(ApiModel):
    """Empezar un ayuno, y terminarlo reenviando el mismo `clientId` con `endedAt`."""

    client_id: str = Field(min_length=1, max_length=36)
    started_at: datetime
    ended_at: datetime | None = None
    goal_hours: int = Field(ge=1, le=72)

    @model_validator(mode="after")
    def _fin_despues_de_inicio(self) -> FastingIn:
        if self.ended_at is not None and self.ended_at < self.started_at:
            raise ValueError("El ayuno no puede terminar antes de empezar")
        return self


class FastingOut(FastingIn):
    pass


class TrendWeekOut(ApiModel):
    #: El lunes de esa semana.
    week_start: date
    #: Días de la semana con al menos una comida apuntada.
    days_logged: int
    #: Promedios solo de los días con comida: un día sin apuntar no es un día de ayuno.
    avg_kcal: float | None
    avg_protein_g: float | None


class NutritionDayOut(ApiModel):
    day: date
    #: Hubo al menos un set hecho ese dia (hora de Managua).
    training_day: bool
    #: None si falta el perfil corporal o el peso: la app pide llenarlos.
    targets: MacrosOut | None
    totals: MacrosOut
    meals: list[MealOut]
    water_ml: int = 0
    #: Cada vaso, del más viejo al más nuevo (para deshacer el último).
    water: list[WaterOut] = []
    #: None si no hay peso apuntado.
    water_goal_ml: int | None = None
    activities: list[ActivityOut] = []
    #: Lo que suman las actividades a la meta del día.
    activity_kcal: int = 0
    micros: MicrosOut = MicrosOut()


class OffProductOut(ApiModel):
    """Un producto de Open Food Facts, todavía sin importar. Valores por 100 g."""

    code: str
    name: str
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


class RecipeIngredientIn(ApiModel):
    food_id: uuid.UUID
    grams: float = Field(gt=0, le=10000)


class RecipeIn(ApiModel):
    """Un plato hecho de ingredientes del catálogo. Se guarda como un alimento más."""

    name: str = Field(min_length=1, max_length=120)
    ingredients: list[RecipeIngredientIn] = Field(min_length=1, max_length=30)
    #: El peso del plato ya hecho. Sin él, se usa la suma de los ingredientes.
    cooked_weight_g: float | None = Field(default=None, gt=0, le=50000)
    portions: list[PortionIO] = Field(default_factory=list, max_length=6)


# ── Widgets del celular ──────────────────────────────────────────────────────


class WidgetTokenOut(ApiModel):
    #: Se ve una sola vez: la base solo guarda su hash.
    token: str


class WidgetTrainingOut(ApiModel):
    mesocycle: str
    total_weeks: int
    week_number: int
    day_number: int
    day_name: str | None
    deload: bool
    #: True si la sesion ya esta abierta (a medias), False si es la siguiente.
    in_progress: bool


class WidgetOut(ApiModel):
    """Lo justo para pintar un widget: el dia de hoy, sin listas largas."""

    day: date
    #: None sin bloque activo o con el bloque terminado.
    training: WidgetTrainingOut | None
    #: None si falta el perfil corporal o el peso.
    targets: MacrosOut | None
    totals: MacrosOut
    water_ml: int
    water_goal_ml: int | None
    weight_kg: float | None
