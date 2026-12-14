"""Del esquema al motor, y vuelta.

Aqui vive la version de servidor de `resolvePlan` del cliente
(`apps/mobile/src/lib/prescription.ts`). La frase que resume el reparto de
autoridad sigue siendo la misma:

    el motor sugiere, el coach decide, el atleta ejecuta

El motor (`app/domain/`) es puro y no sabe que existe una base de datos. Este
modulo es el traductor: lee filas, construye los objetos que el motor espera,
aplica la prescripcion del coach encima y devuelve el plan.

Nada de esto hace commit. La unidad de trabajo la cierra el router.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.domain.autoregulation import plan_exercise, plan_sets
from app.domain.math_utils import parse_leading_int, round6, round_to
from app.domain.projection import DELOAD_LOAD_FACTOR, DELOAD_RIR, DELOAD_SETS
from app.domain.schemas import (
    Aggressiveness,
    Exercise,
    ExercisePlan,
    Feedback,
    JointPain,
    LastPerformance,
    Pump,
    SetLogEntry,
    SetPlan,
    Soreness,
    WorkloadFeel,
)
from app.models import (
    DEFAULT_REST_SECONDS,
    MesocycleExercise,
    Prescription,
    SessionExercise,
    SetLog,
    TrainingSession,
)
from app.services.records import load_from_percent

#: Feedback neutro para la primera semana, cuando todavia no hay historico.
#: Son los valores que NO disparan ninguna regla del motor: sin dolor, sin
#: agujetas, pump moderado y volumen justo. Asi la semana 1 sale del arranque
#: que puso el coach y de nada mas.
NEUTRAL_FEEDBACK = Feedback(
    joint=JointPain.NONE,
    soreness=Soreness.GONE_JUST_IN_TIME,
    pump=Pump.MODERATE,
    volume=WorkloadFeel.RIGHT,
)


async def last_performance(
    session: AsyncSession, mex: MesocycleExercise
) -> LastPerformance | None:
    """Que hizo el atleta la ultima vez con este ejercicio.

    Se busca la sesion COMPLETADA mas reciente. Una sesion a medias no cuenta:
    progresar sobre un entrenamiento que el atleta abandono a la tercera serie
    subiria cargas por un dato que no representa lo que puede levantar.

    Si no hay historico, se devuelve el arranque que puso el coach con feedback
    neutro. **None** significa que no hay ningun peso del que partir -ni
    arranque, ni un set completado con peso, ni la carga de una sesion
    congelada-: el motor necesita SIEMPRE un ultimo peso para calcular, y
    cuando no existe ninguno no se inventa. Quien llama tiene que tratar ese
    caso aparte, sin construir un `Exercise` ni pasar por el motor.
    """
    previous = await session.execute(
        select(SessionExercise)
        .join(TrainingSession)
        .where(
            SessionExercise.mesocycle_exercise_id == mex.id,
            TrainingSession.completed_at.is_not(None),
        )
        .order_by(TrainingSession.completed_at.desc())
        .limit(1)
        .options(
            selectinload(SessionExercise.set_logs),
            selectinload(SessionExercise.feedback),
        )
    )
    se = previous.scalar_one_or_none()

    if se is None:
        if mex.starting_load_kg is None:
            return None
        return LastPerformance(
            weight_kg=mex.starting_load_kg,
            reps=mex.starting_reps,
            rir=mex.target_rir,
            sets=mex.starting_sets,
            feedback=NEUTRAL_FEEDBACK,
        )

    # Solo los top sets: los back-offs van a otra carga y contarian como
    # volumen extra que el motor no pauto.
    done = [log for log in se.set_logs if log.done and log.idx < se.planned_sets]
    fb = se.feedback

    # Se toma el PRIMER set completado como referencia de carga y reps: es el
    # menos contaminado por la fatiga acumulada dentro de la sesion, que es
    # justo lo que el motor modela aparte con el back-off.
    first = done[0] if done else None

    weight = (
        first.weight_kg
        if first is not None and first.weight_kg is not None
        else se.planned_load_kg
    )
    if weight is None:
        return None

    return LastPerformance(
        weight_kg=weight,
        reps=reps_of(first) if first is not None else mex.starting_reps,
        rir=rir_of(first, mex.target_rir) if first is not None else mex.target_rir,
        sets=len(done) if done else se.planned_sets,
        feedback=(
            Feedback(
                joint=JointPain(fb.joint),
                soreness=Soreness(fb.soreness),
                pump=Pump(fb.pump),
                volume=WorkloadFeel(fb.volume),
            )
            if fb is not None
            else NEUTRAL_FEEDBACK
        ),
    )


def reps_of(log: SetLog) -> int:
    value = parse_leading_int(log.reps)
    return value if value > 0 else 1


def rir_of(log: SetLog, fallback: int) -> int:
    """El RPE que teclea el atleta se convierte a RIR: RIR = 10 - RPE.

    Si no lo registro, se asume que cerro en el RIR objetivo. Es la suposicion
    conservadora: no dispara ni subida por holgura ni castigo por pasarse.
    """
    if log.rpe is None or log.rpe.strip() == "":
        return fallback
    rpe = parse_leading_int(log.rpe)
    if rpe <= 0:
        return fallback
    return max(0, min(10, 10 - rpe))


def to_domain_exercise(
    mex: MesocycleExercise, last: LastPerformance, name: str, muscle: str, equipment: str
) -> Exercise:
    """Fila de la base -> objeto que entiende el motor."""
    return Exercise(
        id=str(mex.id),
        name=name,
        muscle=muscle,  # type: ignore[arg-type]
        equipment=equipment,
        rep_lo=mex.rep_lo,
        rep_hi=mex.rep_hi,
        target_rir=mex.target_rir,
        load_increment_kg=mex.load_increment_kg,
        rep_curve=mex.catalog.rep_curve,
        last=last,
    )


def effective_prescription(
    mex: MesocycleExercise, week_number: int | None = None
) -> Prescription | None:
    """La prescripcion que manda en esa semana.

    Orden: la fila de la semana, si no la base, si no ninguna. Cada campo se
    resuelve por separado, asi que retocar solo los sets de la semana 3 no
    borra la carga que el coach habia fijado para todo el bloque.

    La carga es la excepcion: `load_kg` y `load_percent` se resuelven JUNTOS,
    no cada uno por su lado. Si se resolvieran por separado, una semana que
    solo fija porcentaje podria heredar el `load_kg` de la base y acabar con
    los dos a la vez, violando el CHECK que impide tenerlos juntos en una fila
    real. Si la semana toca la carga de cualquiera de las dos formas, manda
    su propio par; si no toca ninguna, se hereda el par entero de la base.
    """
    base = mex.base_prescription
    if week_number is None:
        return _with_scheme(base)

    week = mex.prescription_for(week_number)
    if week is None:
        return _with_scheme(base)
    if base is None:
        return _with_scheme(week)

    week_sets_load = week.load_kg is not None or week.load_percent is not None
    load_kg = week.load_kg if week_sets_load else base.load_kg
    load_percent = week.load_percent if week_sets_load else base.load_percent
    # El back-off tambien va en bloque: mezclar los sets de uno con la carga
    # de otro daria una serie que nadie pauto.
    backoff = week if week.backoff_sets is not None else base
    # La tecnica, igual: su tipo, rondas y cantidad solo tienen sentido juntos.
    technique = week if week.technique is not None else base

    return _with_scheme(
        Prescription(
            mesocycle_exercise_id=mex.id,
            week_number=week_number,
            sets=week.sets if week.sets is not None else base.sets,
            load_kg=load_kg,
            load_percent=load_percent,
            rep_lo=week.rep_lo if week.rep_lo is not None else base.rep_lo,
            rep_hi=week.rep_hi if week.rep_hi is not None else base.rep_hi,
            target_rir=(week.target_rir if week.target_rir is not None else base.target_rir),
            rest_seconds=week.rest_seconds,
            backoff_sets=backoff.backoff_sets,
            backoff_reps=backoff.backoff_reps,
            backoff_load_kg=backoff.backoff_load_kg,
            backoff_load_percent=backoff.backoff_load_percent,
            technique=technique.technique,
            technique_rounds=technique.technique_rounds,
            technique_amount=technique.technique_amount,
            # NULL hereda; `[]` es "esta semana sin esquema" y tambien gana.
            set_reps=week.set_reps if week.set_reps is not None else base.set_reps,
        )
    )


def set_reps_of(p: Prescription | None) -> list[tuple[int, int]] | None:
    """El esquema de reps por serie, o None si todas las series van igual."""
    if p is None or not p.set_reps:
        return None
    return [(int(lo), int(hi)) for lo, hi in p.set_reps]


def set_reps_for(mex: MesocycleExercise, week_number: int) -> list[tuple[int, int]] | None:
    return set_reps_of(effective_prescription(mex, week_number))


_COPIED = (
    "week_number",
    "sets",
    "load_kg",
    "load_percent",
    "rep_lo",
    "rep_hi",
    "target_rir",
    "rest_seconds",
    "backoff_sets",
    "backoff_reps",
    "backoff_load_kg",
    "backoff_load_percent",
    "technique",
    "technique_rounds",
    "technique_amount",
    "set_reps",
)


def _with_scheme(p: Prescription | None) -> Prescription | None:
    """Con esquema por serie, los sets y el rango salen de el.

    Asi todo lo que lee `sets`/`rep_*` (la tabla, la sesion congelada, el
    motor) cuenta lo mismo que el esquema sin saber que existe. Se devuelve
    una copia suelta: tocar la fila la escribiria en la base.
    """
    scheme = set_reps_of(p)
    if p is None or scheme is None:
        return p
    fields = {f: getattr(p, f) for f in _COPIED}
    fields.update(
        sets=len(scheme),
        rep_lo=min(lo for lo, _ in scheme),
        rep_hi=max(hi for _, hi in scheme),
    )
    return Prescription(mesocycle_exercise_id=p.mesocycle_exercise_id, **fields)


def apply_prescription(
    exercise: Exercise, mex: MesocycleExercise, week_number: int | None = None
) -> Exercise:
    """Rango y RIR del coach, si los puso.

    Se aplican ANTES de llamar al motor para que sus sugerencias ya respeten la
    prescripcion, en vez de calcular sobre un rango que el coach descarto.
    """
    p = effective_prescription(mex, week_number)
    if p is None:
        return exercise
    return exercise.model_copy(
        update={
            "rep_lo": p.rep_lo if p.rep_lo is not None else exercise.rep_lo,
            "rep_hi": p.rep_hi if p.rep_hi is not None else exercise.rep_hi,
            "target_rir": (p.target_rir if p.target_rir is not None else exercise.target_rir),
        }
    )


def target_rir_for(mex: MesocycleExercise, week_number: int, is_deload: bool) -> int:
    """El RIR que le toca a este ejercicio en esa semana.

    Lo del coach manda; si no puso nada, el del ejercicio, salvo en el deload,
    que sin RIR fijado a mano va a `DELOAD_RIR`. Lo usan la tabla del coach y la
    sesion del atleta: si cada uno lo resolviera a su manera, el atleta podria
    leer un RIR distinto del que ve su coach.
    """
    p = effective_prescription(mex, week_number)
    if p is not None and p.target_rir is not None:
        return p.target_rir
    return DELOAD_RIR if is_deload else mex.target_rir


def rep_range_for(mex: MesocycleExercise, week_number: int) -> tuple[int, int]:
    """El rango de reps de esa semana: el del coach si lo puso, si no el del ejercicio."""
    p = effective_prescription(mex, week_number)
    if p is not None and p.rep_lo is not None and p.rep_hi is not None:
        return p.rep_lo, p.rep_hi
    return mex.rep_lo, mex.rep_hi


def resolve_plan(
    exercise: Exercise,
    mex: MesocycleExercise,
    aggressiveness: Aggressiveness,
    week_number: int | None = None,
    one_rm_kg: float | None = None,
) -> tuple[ExercisePlan, ExercisePlan]:
    """Devuelve (plan efectivo, sugerencia del motor).

    La sugerencia se conserva para que el coach vea al lado lo que el motor
    habria hecho por su cuenta. Sin eso, la pantalla de edicion no puede
    explicar por que un numero es distinto.

    Lo que el coach fijo manda; lo que dejo vacio lo decide el motor con el RIR
    y el feedback reales. Esa mezcla es el punto: pautar la semana 3 a mano no
    congela las otras cinco.

    `one_rm_kg` es la marca vigente del atleta en este ejercicio, si la hay.
    Esta funcion no la consulta: la pasa quien llama, que es quien tiene la
    sesion asincrona (ver el docstring del modulo). Si la semana esta pautada
    por porcentaje, el llamador tiene que haber comprobado ya que hay marca
    -sesions.py responde 409 antes de llegar aqui si no la hay-, asi que
    `one_rm_kg` llega garantizado cuando `load_percent` esta puesto.
    """
    effective = apply_prescription(exercise, mex, week_number)
    suggestion = plan_exercise(effective, aggressiveness)

    p = effective_prescription(mex, week_number)
    if p is None or (p.sets is None and p.load_kg is None and p.load_percent is None):
        return suggestion, suggestion

    if p.load_percent is not None:
        assert one_rm_kg is not None, "el llamador debe validar la marca antes de resolver"
        load_kg = load_from_percent(one_rm_kg, p.load_percent, exercise.load_increment_kg)
    elif p.load_kg is not None:
        load_kg = p.load_kg
    else:
        load_kg = suggestion.load_kg
    sets = p.sets if p.sets is not None else suggestion.sets

    plan = suggestion.model_copy(
        update={
            "load_kg": load_kg,
            "sets": sets,
            "delta_kg": round6(load_kg - exercise.last.weight_kg),
            "why": _why_from_coach(
                load_overridden=p.load_kg is not None or p.load_percent is not None,
                sets_overridden=p.sets is not None,
                engine_why=suggestion.why,
            ),
        }
    )
    return plan, suggestion


def _why_from_coach(*, load_overridden: bool, sets_overridden: bool, engine_why: str) -> str:
    """Mismo texto que muestra el cliente. Lo lee el atleta, no un log."""
    if load_overridden and sets_overridden:
        return "carga y volumen pautados por tu coach"
    if load_overridden:
        return "carga pautada por tu coach"
    if sets_overridden:
        return f"{engine_why} · volumen pautado por tu coach"
    return engine_why


#: Lo que ve el atleta cuando el ejercicio no tiene ningun peso todavia.
FIRST_SESSION_WHY = "Primera sesión: registra el peso que uses"


def resolve_without_history(
    mex: MesocycleExercise, week_number: int | None, one_rm_kg: float | None
) -> tuple[float | None, int]:
    """Carga y sets cuando no hay NINGUN peso previo del que partir.

    Sin un ultimo peso el motor no puede correr -no tiene con que calcular un
    delta ni un e1RM-, asi que esta rama vive fuera de el. Si el coach fijo una
    carga o un porcentaje para esta semana, esa manda igual que siempre -es una
    instruccion explicita, no algo que dependa del historico-; si no fijo nada,
    no hay ningun peso que ofrecer y el llamador tiene que dejarlo en blanco.
    """
    p = effective_prescription(mex, week_number)
    sets = p.sets if p is not None and p.sets is not None else mex.starting_sets

    if p is None:
        return None, sets
    if p.load_kg is not None:
        return p.load_kg, sets
    if p.load_percent is not None:
        assert one_rm_kg is not None, "el llamador debe validar la marca antes de resolver"
        return load_from_percent(one_rm_kg, p.load_percent, mex.load_increment_kg), sets
    return None, sets


def resolve_backoff(
    p: Prescription | None, one_rm_kg: float | None, increment_kg: float
) -> tuple[int, int, float | None] | None:
    """(sets, reps, kilos) del back-off, o None si la semana no lleva.

    Los kilos salen None si esta pautado por % y no hay marca: igual que el
    top, la tabla lo marca y generar la sesion se niega.
    """
    if p is None or p.backoff_sets is None or p.backoff_reps is None:
        return None
    if p.backoff_load_kg is not None:
        load_kg: float | None = p.backoff_load_kg
    elif p.backoff_load_percent is not None and one_rm_kg is not None:
        load_kg = load_from_percent(one_rm_kg, p.backoff_load_percent, increment_kg)
    else:
        load_kg = None
    return p.backoff_sets, p.backoff_reps, load_kg


def resolve_technique(p: Prescription | None, is_deload: bool) -> dict:
    """La tecnica del ultimo set lista para guardar o pintar. En deload, ninguna.

    El deload existe para descargar fatiga: una tecnica de intensidad pautada
    para todo el bloque no tiene sentido justo esa semana.
    """
    if p is None or p.technique is None or is_deload:
        return {"technique": None, "technique_rounds": None, "technique_amount": None}
    return {
        "technique": p.technique,
        "technique_rounds": p.technique_rounds,
        "technique_amount": p.technique_amount,
    }


def rest_seconds_for(mex: MesocycleExercise, week_number: int | None = None) -> int:
    """El descanso SIEMPRE lo pauta el coach: no tiene modo automatico."""
    p = effective_prescription(mex, week_number)
    return p.rest_seconds if p is not None else DEFAULT_REST_SECONDS


def sets_for(
    exercise: Exercise,
    plan: ExercisePlan,
    logs: list[SetLog],
    set_reps: list[tuple[int, int]] | None = None,
) -> list[SetPlan]:
    """Objetivo set a set, recalculado con lo que el atleta ya registro hoy."""
    by_index: dict[int, SetLog] = {log.idx: log for log in logs}
    size = max(max(by_index) + 1, plan.sets) if by_index else plan.sets

    log_entries: list[SetLogEntry | None] = []
    for i in range(size):
        log = by_index.get(i)
        log_entries.append(
            SetLogEntry(
                weight_kg=log.weight_kg,
                reps=log.reps,
                rpe=log.rpe,
                sub_sets=log.sub_sets,
                done=log.done,
            )
            if log is not None
            else None
        )
    return plan_sets(exercise, plan, log_entries, set_reps)


# ── Proyeccion del bloque entero ─────────────────────────────────────────────


def project_grid(
    exercise: Exercise | None,
    mex: MesocycleExercise,
    aggressiveness: Aggressiveness,
    total_weeks: int,
    one_rm_kg: float | None = None,
    final_deload: bool = True,
    deload_week: int | None = None,
) -> list[dict]:
    """Que hara este ejercicio en cada semana del bloque.

    El esquema es el de doble progresion, igual que `project_mesocycle` del
    motor: se sube un incremento de carga por semana y la ultima es el deload.
    Se reutilizan sus constantes a proposito, para que esta tabla y la que
    dibuja el movil no puedan contar cosas distintas.

    Lo que el coach fija en una semana **arrastra**: si fuerza 80 kg en la
    semana 3, la 4 progresa desde 80 y no desde donde iba la prevision. Un
    porcentaje resuelto a kilos arrastra igual que un kilo fijado a mano; si
    no hay marca para resolverlo, la celda queda en blanco (`load_kg = None`,
    `needs_one_rm = True`) y NO mueve el ancla, porque no hay ningun kilo real
    que arrastrar.

    `exercise` es None cuando no hay NINGUN peso previo -ni arranque, ni
    historico- del que el motor pueda partir (ver `last_performance`). Sin el,
    no hay ninguna sugerencia propia que calcular: la fila entera sale en
    blanco hasta que el coach fije un kilo o un porcentaje resoluble a mano en
    alguna semana, y desde ahi progresa exactamente igual que cualquier otra.

    Esto es una PREVISION. Lo que de verdad pase lo recalcula el servidor con
    el RIR y el feedback reales cuando se genere cada sesion.
    """
    increment = mex.load_increment_kg
    rows: list[dict] = []

    #: Desde donde extrapolar, y desde que semana. Se mueve cada vez que el
    #: coach fija una carga a mano. None mientras no haya ningun ancla real.
    if exercise is not None:
        base = plan_exercise(apply_prescription(exercise, mex), aggressiveness)
        anchor_load: float | None = base.load_kg
        anchor_sets = base.sets
    else:
        anchor_load = None
        anchor_sets = mex.starting_sets
    anchor_week = 1

    for week in range(1, total_weeks + 1):
        # La de mitad de bloque o la ultima (`Mesocycle.is_deload_week`).
        is_deload = week == deload_week or (final_deload and week == total_weeks)

        p = effective_prescription(mex, week)

        rep_lo = p.rep_lo if p is not None and p.rep_lo is not None else mex.rep_lo
        rep_hi = p.rep_hi if p is not None and p.rep_hi is not None else mex.rep_hi
        target_rir = target_rir_for(mex, week, is_deload)

        if is_deload:
            sets = DELOAD_SETS
            load_kg = (
                None
                if anchor_load is None
                else round_to(anchor_load * DELOAD_LOAD_FACTOR, increment)
            )
            if p is None or p.rep_hi is None:
                rep_hi = rep_lo
        else:
            sets = anchor_sets
            offset = week - anchor_week
            load_kg = (
                None
                if anchor_load is None
                else round_to(anchor_load + offset * increment, increment)
            )

        needs_one_rm = False

        if p is not None and p.sets is not None:
            sets = p.sets
            anchor_sets = p.sets
        if p is not None and p.load_kg is not None:
            load_kg = p.load_kg
            anchor_load = p.load_kg
            anchor_week = week
        elif p is not None and p.load_percent is not None:
            if one_rm_kg is not None:
                load_kg = load_from_percent(one_rm_kg, p.load_percent, increment)
                anchor_load = load_kg
                anchor_week = week
            else:
                needs_one_rm = True
                load_kg = None

        backoff = resolve_backoff(p, one_rm_kg, increment)
        rows.append(
            {
                **resolve_technique(p, is_deload),
                "backoff_sets": backoff[0] if backoff else None,
                "backoff_reps": backoff[1] if backoff else None,
                "backoff_load_kg": backoff[2] if backoff else None,
                "backoff_load_percent": p.backoff_load_percent if backoff else None,
                "backoff_needs_one_rm": backoff is not None and backoff[2] is None,
                "week_number": week,
                "is_deload": is_deload,
                "sets": sets,
                "load_kg": load_kg,
                "load_percent": p.load_percent if p is not None else None,
                "one_rm_kg": one_rm_kg,
                "needs_one_rm": needs_one_rm,
                "rep_lo": rep_lo,
                "rep_hi": rep_hi,
                "set_reps": set_reps_of(p),
                "target_rir": target_rir,
                "rest_seconds": rest_seconds_for(mex, week),
                "sets_overridden": p is not None and p.sets is not None,
                "load_overridden": (
                    p is not None and (p.load_kg is not None or p.load_percent is not None)
                ),
                "reps_overridden": p is not None and p.rep_lo is not None,
                "rir_overridden": p is not None and p.target_rir is not None,
            }
        )

    return rows
