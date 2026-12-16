/**
 * Lo que pinta el widget "Entreno de hoy", sin nada de React Native.
 *
 * El widget recibe datos por dos caminos y los dos acaban en el mismo
 * `WidgetSnapshot`:
 *
 *   1. **La app**, cada vez que cambia la sesión de hoy (abrir el día, marcar
 *      un set, terminar). Es instantáneo y funciona sin red, y es lo único que
 *      sabe el progreso de los sets que todavía están en la cola.
 *   2. **El servidor** (`GET /widget`), cuando Android despierta al widget cada
 *      30 minutos. Es lo único que se entera de cambios hechos fuera del
 *      teléfono: el coach generó el día, o arrancó un bloque en cola.
 *
 * Ninguno de los dos lo sabe todo —la app no conoce el nombre del bloque ni si
 * el día siguiente cae en deload; el servidor no conoce los sets sin subir—,
 * así que `mergeSnapshot` completa lo que falta con lo que ya había, siempre
 * que se hable del mismo día.
 *
 * Vive en `src/lib` para que vitest lo pruebe: el resto del widget es JSX de
 * Android y no corre en Node.
 */

import type { LocalMark } from '@/lib/marks';
import { repsLabel, setLabel } from '@/lib/prescription';
import { type Unit, formatLoad, toDisplay, toKg } from '@/lib/units';

export type WidgetState =
  /** Hay una sesión abierta a medias. */
  | 'in_progress'
  /** No hay sesión abierta: este es el día que toca abrir. */
  | 'next'
  /** Hizo todos los días del bloque. */
  | 'finished'
  /** Sin bloque activo (o el servidor no distingue si terminó). */
  | 'none'
  /** No hay sesión iniciada, o la cuenta no es de atleta. */
  | 'signed_out';

export interface WidgetSnapshot {
  state: WidgetState;
  mesocycle: string | null;
  totalWeeks: number | null;
  weekNumber: number | null;
  dayNumber: number | null;
  /** Nombre que puso el coach ("Push A"). null = "Día N". */
  dayName: string | null;
  /** null = no se sabe (la app no lo conoce para el día siguiente). */
  deload: boolean | null;
  /** Sets hechos (o saltados con motivo) sobre el total. Solo con sesión abierta. */
  progress: { done: number; total: number } | null;
  /**
   * La serie que toca, con sesión abierta. undefined = no se sabe (lo que
   * llega del servidor); null = no queda ninguna.
   */
  focus?: FocusSet | null;
  /** El peso y las reps que se registrarán al tocar HECHO. Mismo criterio. */
  draft?: Draft | null;
  /** ISO 8601: cuándo se calculó. */
  updatedAt: string;
}

/** Lo que devuelve `GET /widget`, solo la parte de entreno. */
export interface WidgetTrainingApi {
  mesocycle: string;
  totalWeeks: number;
  weekNumber: number;
  dayNumber: number;
  dayName: string | null;
  deload: boolean;
  inProgress: boolean;
}

/** La serie que toca, ya en textos. */
export interface FocusSet {
  sessionId: string;
  exerciseId: string;
  index: number;
  exerciseName: string;
  /** "Set 2 de 4", "Back-off 1 de 2". */
  setText: string;
  /** "6-8 reps · RIR 2". */
  targetText: string;
  restSeconds: number;
  /** El último set con técnica lleva sus partes ("4+3"): se termina en la app. */
  needsApp: boolean;
}

/** Lo que el widget registrará. Siempre en kg, como todo el estado. */
export interface Draft {
  exerciseId: string;
  index: number;
  weightKg: number;
  reps: number;
  unit: Unit;
}

/** Un set de la sesión con la marca local ya encima. */
export interface WidgetSet {
  index: number;
  backoff: boolean;
  targetWeightKg: number | null;
  targetReps: number | null;
  repLo?: number | null;
  repHi?: number | null;
  done: boolean;
  skipReason: string | null;
  loggedWeightKg: number | null;
  loggedReps: string | null;
}

export interface WidgetExercise {
  id: string;
  name: string;
  restSeconds: number;
  targetRir?: number | null;
  repLo?: number | null;
  repHi?: number | null;
  /** Tiene técnica de intensidad en su último set. */
  technique: boolean;
  /** Peso del top set la vez anterior, en kg. */
  lastWeightKg: number | null;
  sets: WidgetSet[];
}

/** La primera serie ni hecha ni saltada. La misma que enfoca la pantalla de entreno. */
export function firstPendingSet<
  E extends { sets: readonly { index: number; done: boolean; skipReason: string | null }[] },
>(exercises: readonly E[]): { exercise: E; set: E['sets'][number] } | null {
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      if (!set.done && set.skipReason === null) return { exercise, set };
    }
  }
  return null;
}

/**
 * La serie que toca y lo que el widget propone registrar en ella.
 *
 * `restOverride` es el descanso fijo que eligió el atleta en Ajustes.
 */
export function focusOf(
  exercises: readonly WidgetExercise[],
  sessionId: string,
  unit: Unit,
  restOverride: number | null,
): { focus: FocusSet; draft: Draft } | null {
  const found = firstPendingSet(exercises);
  if (found === null) return null;
  const { exercise, set } = found;

  const reps =
    set.targetReps !== null
      ? `${set.targetReps}`
      : repsLabel(set.repLo ?? exercise.repLo, set.repHi ?? exercise.repHi);
  const parts = [
    reps === null ? null : `${reps} reps`,
    exercise.targetRir == null ? null : `RIR ${exercise.targetRir}`,
  ].filter((p) => p !== null);

  const last = exercise.sets[exercise.sets.length - 1];
  return {
    focus: {
      sessionId,
      exerciseId: exercise.id,
      index: set.index,
      exerciseName: exercise.name,
      setText: setLabel(exercise.sets, set.index),
      targetText: parts.join(' · '),
      restSeconds: restOverride ?? exercise.restSeconds,
      needsApp: exercise.technique && last?.index === set.index,
    },
    draft: initialDraft(exercise, set, unit),
  };
}

/**
 * Lo que se propone registrar antes de tocar los − / +.
 *
 * Peso: la serie anterior de hoy, si no lo pautado, si no lo de la vez
 * anterior, si no 0. Reps: la serie anterior de hoy, si no lo pautado, si no
 * el tope del rango.
 */
export function initialDraft(exercise: WidgetExercise, set: WidgetSet, unit: Unit): Draft {
  const before = exercise.sets.filter(
    (s) => s.index < set.index && s.done && s.skipReason === null && s.loggedWeightKg !== null,
  );
  const prev = before[before.length - 1];
  const prevReps = Number.parseInt(prev?.loggedReps ?? '', 10);

  const weightKg = prev?.loggedWeightKg ?? set.targetWeightKg ?? exercise.lastWeightKg ?? 0;
  const reps = Number.isFinite(prevReps)
    ? prevReps
    : (set.targetReps ?? set.repHi ?? exercise.repHi ?? set.repLo ?? exercise.repLo ?? 8);

  return {
    exerciseId: exercise.id,
    index: set.index,
    // Al paso de la unidad: con libras, 83.9 kg se ve y se sube como 185 lb.
    weightKg: toKg(roundToStep(toDisplay(weightKg, unit), unit), unit),
    reps: Math.max(1, reps),
    unit,
  };
}

/** 5 lb o 2.5 kg: el salto de discos más chico del gimnasio. */
function weightStep(unit: Unit): number {
  return unit === 'lb' ? 5 : 2.5;
}

function roundToStep(value: number, unit: Unit): number {
  const step = weightStep(unit);
  return Math.round(value / step) * step;
}

/** Un toque en − o +. El peso nunca baja de 0 ni las reps de 1. */
export function stepDraft(draft: Draft, field: 'weight' | 'reps', dir: 1 | -1): Draft {
  if (field === 'reps') return { ...draft, reps: Math.max(1, draft.reps + dir) };
  const shown = roundToStep(toDisplay(draft.weightKg, draft.unit), draft.unit);
  const next = Math.max(0, shown + dir * weightStep(draft.unit));
  return { ...draft, weightKg: toKg(next, draft.unit) };
}

/** Lo que se guarda al tocar HECHO. Peso 0 = sin peso, como en la app. */
export function markFromDraft(draft: Draft, now: Date = new Date()): LocalMark {
  return {
    done: true,
    weightKg: draft.weightKg > 0 ? draft.weightKg : null,
    reps: String(draft.reps),
    rpe: null,
    subSets: null,
    loadNote: null,
    skipReason: null,
    loggedAt: now.toISOString(),
  };
}

/**
 * El borrador que ya había vale mientras se hable de la misma serie: son los
 * − / + que el atleta ya tocó. Al cambiar de serie, el nuevo.
 */
export function keepDraft(previous: Draft | null | undefined, incoming: Draft | null): Draft | null {
  if (
    previous != null &&
    incoming !== null &&
    previous.exerciseId === incoming.exerciseId &&
    previous.index === incoming.index &&
    previous.unit === incoming.unit
  ) {
    return previous;
  }
  return incoming;
}

const EMPTY = {
  mesocycle: null,
  totalWeeks: null,
  weekNumber: null,
  dayNumber: null,
  dayName: null,
  deload: null,
  progress: null,
} as const;

export function signedOutSnapshot(now: Date = new Date()): WidgetSnapshot {
  return { state: 'signed_out', ...EMPTY, updatedAt: now.toISOString() };
}

/** Desde la respuesta del servidor. `training: null` = sin bloque o terminado. */
export function snapshotFromServer(
  training: WidgetTrainingApi | null,
  now: Date = new Date(),
): WidgetSnapshot {
  if (training === null) {
    return { state: 'none', ...EMPTY, updatedAt: now.toISOString() };
  }
  return {
    state: training.inProgress ? 'in_progress' : 'next',
    mesocycle: training.mesocycle,
    totalWeeks: training.totalWeeks,
    weekNumber: training.weekNumber,
    dayNumber: training.dayNumber,
    dayName: cleanDayName(training.dayName, training.dayNumber),
    deload: training.deload,
    progress: null,
    updatedAt: now.toISOString(),
  };
}

/** Lo mínimo de la sesión abierta que necesita el widget. */
export interface AppSession {
  weekNumber: number;
  dayNumber: number;
  dayLabel: string | null;
  isDeload: boolean;
  /** Cada set ya con la marca local encima. */
  sets: { done: boolean; skipped: boolean }[];
  /** La serie que toca y su borrador (`focusOf`). Sin calcular, se queda lo anterior. */
  focus?: { focus: FocusSet; draft: Draft } | null;
}

/** Desde el store de la sesión de hoy. */
export function snapshotFromApp(
  input: {
    session: AppSession | null;
    next: { weekNumber: number; dayNumber: number; dayName: string | null } | null;
    finished: boolean;
  },
  now: Date = new Date(),
): WidgetSnapshot {
  const updatedAt = now.toISOString();
  const { session, next, finished } = input;

  if (session !== null) {
    // Mismo criterio que el contador de la pantalla: un set saltado con motivo
    // ya no está pendiente.
    const done = session.sets.filter((s) => s.done || s.skipped).length;
    return {
      ...EMPTY,
      state: 'in_progress',
      weekNumber: session.weekNumber,
      dayNumber: session.dayNumber,
      dayName: cleanDayName(session.dayLabel, session.dayNumber),
      deload: session.isDeload,
      progress: { done, total: session.sets.length },
      ...(session.focus === undefined
        ? {}
        : { focus: session.focus?.focus ?? null, draft: session.focus?.draft ?? null }),
      updatedAt,
    };
  }
  if (next !== null) {
    return {
      ...EMPTY,
      state: 'next',
      weekNumber: next.weekNumber,
      dayNumber: next.dayNumber,
      dayName: cleanDayName(next.dayName, next.dayNumber),
      focus: null,
      draft: null,
      updatedAt,
    };
  }
  return { ...EMPTY, state: finished ? 'finished' : 'none', focus: null, draft: null, updatedAt };
}

/**
 * Lo nuevo manda; lo que no sabe se toma de lo anterior si es el mismo día.
 *
 * - Nombre del bloque, semanas totales y deload: los da el servidor y la app
 *   no, así que sobreviven a una actualización de la app del mismo día.
 * - Progreso: lo da la app y el servidor no.
 * - "Terminado": el servidor lo dice igual que "sin bloque" (`training: null`);
 *   si la app ya sabía que terminó, se conserva.
 */
export function mergeSnapshot(
  previous: WidgetSnapshot | null,
  incoming: WidgetSnapshot,
): WidgetSnapshot {
  if (previous === null) return incoming;

  if (incoming.state === 'none' && previous.state === 'finished') {
    return { ...previous, updatedAt: incoming.updatedAt };
  }

  const sameDay =
    incoming.weekNumber !== null &&
    incoming.weekNumber === previous.weekNumber &&
    incoming.dayNumber === previous.dayNumber;
  if (!sameDay) {
    // Cambió de día. El nombre del bloque y las semanas siguen valiendo si es
    // el mismo bloque, pero la app no lo sabe. La pista: dentro de un bloque
    // las semanas solo avanzan. Si la semana retrocede, empezó otro bloque y
    // lo viejo se descarta hasta que el servidor diga el nombre nuevo.
    if (
      incoming.weekNumber === null ||
      previous.weekNumber === null ||
      incoming.weekNumber < previous.weekNumber
    ) {
      return incoming;
    }
    return {
      ...incoming,
      mesocycle: incoming.mesocycle ?? previous.mesocycle,
      totalWeeks: incoming.totalWeeks ?? previous.totalWeeks,
    };
  }

  return {
    ...incoming,
    mesocycle: incoming.mesocycle ?? previous.mesocycle,
    totalWeeks: incoming.totalWeeks ?? previous.totalWeeks,
    dayName: incoming.dayName ?? previous.dayName,
    deload: incoming.deload ?? previous.deload,
    progress:
      incoming.state === 'in_progress' ? (incoming.progress ?? previous.progress) : null,
    ...(incoming.state === 'in_progress'
      ? {
          // undefined (no se sabe) solo si ninguno de los dos lo sabe.
          focus: incoming.focus !== undefined ? incoming.focus : previous.focus,
          draft:
            incoming.draft !== undefined ? keepDraft(previous.draft, incoming.draft) : previous.draft,
        }
      : { focus: null, draft: null }),
  };
}

/** Los textos del widget, ya decididos. El JSX solo los coloca. */
export interface WidgetText {
  /** Etiqueta pequeña de arriba: "EN CURSO", "SIGUIENTE"... */
  label: string;
  /** Nombre del bloque, a la derecha de la etiqueta. */
  block: string | null;
  title: string;
  subtitle: string;
  /** "8/20 sets". */
  progressText: string | null;
  /** 0..1, o null sin sesión abierta. */
  progressRatio: number | null;
  deload: boolean;
  /** Los − / + y el HECHO de la serie que toca. null = no se pintan. */
  controls: {
    weightText: string;
    repsText: string;
    /** Lo que viaja en cada toque, para ignorar los que llegan tarde. */
    target: { exerciseId: string; index: number };
  } | null;
}

export function widgetText(s: WidgetSnapshot): WidgetText {
  const base = {
    block: s.mesocycle,
    progressText: null,
    progressRatio: null,
    deload: false,
    controls: null,
  };

  switch (s.state) {
    case 'signed_out':
      return { ...base, block: null, label: 'THE CAGE', title: 'Entra como atleta', subtitle: 'Toca para abrir la app' };
    case 'finished':
      return { ...base, label: 'BLOQUE TERMINADO', title: 'Hiciste todos los días', subtitle: 'Tu coach prepara el siguiente bloque' };
    case 'none':
      return { ...base, label: 'THE CAGE', title: 'Sin entreno pendiente', subtitle: 'Tu coach todavía no activa tu siguiente bloque' };
    case 'in_progress':
    case 'next': {
      const p = s.state === 'in_progress' ? s.progress : null;
      const day = {
        block: s.mesocycle,
        label: s.state === 'in_progress' ? 'EN CURSO' : 'SIGUIENTE',
        title: dayTitle(s.dayNumber, s.dayName),
        subtitle: weekText(s.weekNumber, s.totalWeeks),
        progressText: p === null ? null : `${p.done}/${p.total} sets`,
        progressRatio: p === null || p.total === 0 ? null : Math.min(1, p.done / p.total),
        deload: s.deload === true,
        controls: null,
      };
      if (s.state !== 'in_progress') return day;

      const f = s.focus ?? null;
      if (f === null) {
        // Sin serie pendiente pero sin cerrar: el cierre (y el feedback) es de la app.
        return s.focus === null && p !== null && p.total > 0
          ? { ...day, subtitle: 'Todo hecho · ciérralo en la app' }
          : day;
      }
      const d = s.draft ?? null;
      const usable = d !== null && d.exerciseId === f.exerciseId && d.index === f.index && !f.needsApp;
      return {
        ...day,
        // Con la serie a la vista, el día pasa a la esquina si no hay nombre de bloque.
        block: s.mesocycle ?? (dayTitle(s.dayNumber, s.dayName) || null),
        title: f.exerciseName,
        subtitle: [f.setText, f.needsApp ? 'termínalo en la app' : f.targetText]
          .filter((x) => x.length > 0)
          .join(' · '),
        controls: usable
          ? {
              weightText: d.weightKg > 0 ? formatLoad(d.weightKg, d.unit) : `— ${d.unit}`,
              repsText: `${d.reps} reps`,
              target: { exerciseId: f.exerciseId, index: f.index },
            }
          : null,
      };
    }
  }
}

/** "Día 2 · Push A" | "Día 2". */
function dayTitle(dayNumber: number | null, dayName: string | null): string {
  if (dayNumber === null) return dayName ?? 'Tu entreno';
  return dayName === null ? `Día ${dayNumber}` : `Día ${dayNumber} · ${dayName}`;
}

/** "Semana 3 de 7" | "Semana 3". */
function weekText(week: number | null, total: number | null): string {
  if (week === null) return '';
  return total === null ? `Semana ${week}` : `Semana ${week} de ${total}`;
}

/**
 * El nombre del día, o null si no aporta nada. La sesión trae `dayLabel`, que
 * sin nombre del coach puede ser "Día 2" o vacío: pintarlo daría "Día 2 · Día 2".
 */
function cleanDayName(name: string | null, dayNumber: number): string | null {
  const trimmed = name?.trim() ?? '';
  if (trimmed.length === 0) return null;
  const plain = trimmed.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (plain === `dia ${dayNumber}`) return null;
  return trimmed;
}
