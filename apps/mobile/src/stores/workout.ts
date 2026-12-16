/**
 * La sesión de hoy.
 *
 * Sustituye a la sesión local de demostración: lo que se entrena ahora es lo
 * que el coach generó en el servidor.
 *
 * La regla que gobierna todo este archivo: **entrenar nunca espera a la red.**
 * El atleta está en un sótano con el teléfono en el suelo entre serie y serie.
 * Así que cada acción hace tres cosas, en este orden:
 *
 *   1. actualiza la pantalla al instante,
 *   2. escribe en SQLite,
 *   3. encola el envío al servidor.
 *
 * Si hay red, la cola se vacía en segundos y no se nota. Si no la hay, tampoco
 * se nota: se vacía cuando vuelva. Lo único que cambia es el contador de
 * pendientes.
 *
 * El servidor deduplica por `clientId`, así que reintentar es seguro incluso
 * cuando el envío SÍ llegó y lo que se perdió fue la respuesta.
 */

import { create } from 'zustand';
import type { Feedback } from '@cage/engine';

import { ApiError } from '@/api/client';
import { currentSession, openNextSession } from '@/api/endpoints';
import type { NextUpOut, SessionOut, SetLogIn } from '@/api/types';
import {
  cacheSession,
  newClientId,
  readCachedSession,
  readLastCachedSession,
  upsertSetLog,
} from '@/db';
import { type LocalMark, applyMark } from '@/lib/marks';
import { type Unsent, unsentFor } from '@/lib/unsent';
import {
  enqueueComplete,
  enqueueFeedback,
  enqueueSets,
  unsentRows,
} from '@/sync/queue';
import { useSync } from '@/stores/sync';

interface WorkoutState {
  session: SessionOut | null;
  /** Qué día toca abrir cuando no hay sesión abierta. Lo calcula el servidor. */
  next: NextUpOut | null;
  /** Tiene bloque y ya hizo todos sus días. */
  finished: boolean;
  loading: boolean;
  error: string | null;
  /** true si lo que se ve salió de la caché y no del servidor. */
  stale: boolean;
  /** El entreno se terminó en este teléfono y su cierre sigue en la cola. */
  savedOffline: boolean;

  /** Marcas locales, por `${sessionExerciseId}:${index}`. */
  marks: Record<string, LocalMark>;
  /** Ejercicios con feedback ya reportado en este dispositivo. */
  feedbackDone: Record<string, boolean>;

  load: (athleteId?: string) => Promise<void>;
  /** El atleta abre su día: el servidor decide cuál. */
  openNext: () => Promise<void>;
  toggleSet: (
    sessionExerciseId: string,
    index: number,
    targetWeightKg: number,
    targetReps: number,
  ) => Promise<void>;
  reportSet: (
    sessionExerciseId: string,
    index: number,
    patch: {
      weightKg: number | null;
      reps: string | null;
      rpe: string | null;
      subSets?: string | null;
      loadNote?: string | null;
    },
  ) => Promise<void>;
  /** Marca esos sets como no hechos, con su motivo. Motivo null los devuelve a pendientes. */
  skipSets: (sessionExerciseId: string, indexes: number[], reason: string | null) => Promise<void>;
  saveFeedback: (sessionExerciseId: string, feedback: Feedback) => Promise<void>;
  complete: () => Promise<void>;
}

const key = (sessionExerciseId: string, index: number) =>
  `${sessionExerciseId}:${index}`;

export const useWorkout = create<WorkoutState>((set, get) => ({
  session: null,
  next: null,
  finished: false,
  loading: false,
  error: null,
  stale: false,
  savedOffline: false,
  marks: {},
  feedbackDone: {},

  load: async (athleteId) => {
    set({ loading: true, error: null });
    // La cola se lee ANTES de pedir al servidor: lo que salga de ella después
    // de este punto ya estará en el servidor cuando responda.
    const rows = await unsentRows().catch(() => []);
    try {
      let session: SessionOut | null;
      try {
        const res = await currentSession(athleteId);
        session = res.session;
        if (session !== null) await cacheSession(session.id, session);
        set({ next: res.next, finished: res.finished, stale: false });
      } catch (error) {
        // Sin red se abre lo último que se vio. Perder el entrenamiento por no
        // tener cobertura sería el peor fallo posible de esta app.
        session = await readLastCachedSession<SessionOut>();
        set({
          // Sin red no se sabe qué toca: solo se puede retomar lo ya guardado.
          next: null,
          finished: false,
          stale: session !== null,
          error:
            session !== null
              ? null
              : error instanceof ApiError && error.offline
                ? 'Sin conexión y nada guardado todavía.'
                : 'No se pudo cargar la sesión.',
        });
      }

      // Lo hecho sin red se pinta encima: la caché (y el servidor, hasta que
      // la cola suba) no lo tienen.
      const unsent = session === null ? null : unsentFor(rows, session.id);
      const marks = unsent === null ? {} : marksOf(unsent);
      const savedOffline = unsent?.completed === true;
      set({
        // Terminado aquí pero sin subir: no se reabre como si siguiera en curso.
        session: savedOffline ? null : session,
        savedOffline,
        ...(savedOffline ? { next: null } : {}),
        marks,
        feedbackDone: unsent?.feedback ?? {},
      });
    } finally {
      set({ loading: false });
    }
  },

  openNext: async () => {
    set({ loading: true, error: null });
    try {
      const session = await openNextSession();
      await cacheSession(session.id, session);
      set({ session, next: null, stale: false, savedOffline: false, marks: {}, feedbackDone: {} });
    } catch (error) {
      console.error('[cage] no se pudo abrir el dia:', error);
      set({
        error:
          error instanceof ApiError
            ? error.offline
              ? 'Sin conexión con el servidor.'
              : error.message
            : 'No se pudo abrir tu día.',
      });
    } finally {
      set({ loading: false });
    }
  },

  toggleSet: async (sessionExerciseId, index, targetWeightKg, targetReps) => {
    const id = key(sessionExerciseId, index);
    const current = get().marks[id];
    const done = !(current?.done ?? serverDone(get().session, sessionExerciseId, index));

    // Al marcar sin haber tocado nada se asume que hizo lo pautado. Es lo que
    // pasa el 90% de las veces, y obligar a teclear peso y reps en cada serie
    // haría que nadie use la app entrenando.
    const mark: LocalMark = {
      done,
      weightKg: current?.weightKg ?? targetWeightKg,
      reps: current?.reps ?? String(targetReps),
      rpe: current?.rpe ?? null,
      subSets: current?.subSets ?? null,
      loadNote: current?.loadNote ?? null,
      skipReason: null,
      loggedAt: new Date().toISOString(),
    };

    set({ marks: { ...get().marks, [id]: mark } });
    await persistMark(sessionExerciseId, index, mark);
  },

  reportSet: async (sessionExerciseId, index, patch) => {
    const id = key(sessionExerciseId, index);
    const current = get().marks[id];

    const mark: LocalMark = {
      // Reportar una desviación implica que la serie se hizo.
      done: true,
      weightKg: patch.weightKg,
      reps: patch.reps,
      rpe: patch.rpe,
      subSets: patch.subSets ?? null,
      loadNote: patch.loadNote ?? null,
      skipReason: null,
      loggedAt: new Date().toISOString(),
    };
    void current;

    set({ marks: { ...get().marks, [id]: mark } });
    await persistMark(sessionExerciseId, index, mark);
  },

  skipSets: async (sessionExerciseId, indexes, reason) => {
    const mark: LocalMark = {
      done: false,
      weightKg: null,
      reps: null,
      rpe: null,
      subSets: null,
      loadNote: null,
      skipReason: reason,
      loggedAt: new Date().toISOString(),
    };
    const marks = { ...get().marks };
    for (const i of indexes) marks[key(sessionExerciseId, i)] = mark;
    set({ marks });
    for (const i of indexes) await persistMark(sessionExerciseId, i, mark);
  },

  saveFeedback: async (sessionExerciseId, feedback) => {
    const session = get().session;
    if (session === null) return;

    set({ feedbackDone: { ...get().feedbackDone, [sessionExerciseId]: true } });
    await enqueueFeedback(session.id, { sessionExerciseId, feedback });
    void useSync.getState().sync();
  },

  complete: async () => {
    const session = get().session;
    if (session === null) return;

    await enqueueComplete(session.id);
    void useSync.getState().sync();
  },
}));

/** Lo marcado en la pantalla, sobre la sesión abierta. */
async function persistMark(sessionExerciseId: string, index: number, mark: LocalMark): Promise<void> {
  const session = useWorkout.getState().session;
  if (session === null) return;
  await logSet(session.id, sessionExerciseId, index, mark);
  void useSync.getState().sync();
}

/**
 * Guarda un set marcado: en SQLite, en la copia guardada de la sesión y en la
 * cola. No sube nada: eso lo hace quien llama (`sync()` en la app, `drain()`
 * en el widget).
 *
 * La usan la pantalla y el widget, que corre sin pantalla.
 */
export async function logSet(
  sessionId: string,
  sessionExerciseId: string,
  index: number,
  mark: LocalMark,
): Promise<void> {
  // El clientId se genera aquí y viaja al servidor: es lo que hace que
  // reenviar el mismo set no lo duplique.
  const clientId = newClientId();

  await upsertSetLog(sessionExerciseId, index, {
    weightKg: mark.weightKg,
    reps: mark.reps,
    rpe: mark.rpe,
    done: mark.done,
  });

  const cached = await readCachedSession<SessionOut>(sessionId);
  if (cached !== null) {
    await cacheSession(sessionId, applyMark(cached, sessionExerciseId, index, mark));
  }

  const payload: SetLogIn = {
    clientId,
    sessionExerciseId,
    index,
    weightKg: mark.weightKg,
    reps: mark.reps,
    rpe: mark.rpe,
    subSets: mark.subSets,
    loadNote: mark.loadNote,
    done: mark.done,
    loggedAt: mark.loggedAt,
    skipReason: mark.skipReason,
  };

  await enqueueSets(sessionId, [payload]);
}

/** Las marcas que siguen en la cola, como las pinta la pantalla. */
export function marksOf(unsent: Unsent): Record<string, LocalMark> {
  const marks: Record<string, LocalMark> = {};
  for (const [k, s] of Object.entries(unsent.sets)) {
    marks[k] = {
      done: s.done,
      weightKg: s.weightKg,
      reps: s.reps,
      rpe: s.rpe,
      subSets: s.subSets,
      loadNote: s.loadNote ?? null,
      skipReason: s.skipReason ?? null,
      loggedAt: s.loggedAt,
    };
  }
  return marks;
}

/** Lo que el servidor cree que está hecho, antes de las marcas locales. */
function serverDone(
  session: SessionOut | null,
  sessionExerciseId: string,
  index: number,
): boolean {
  if (session === null) return false;
  const exercise = session.exercises.find((e) => e.id === sessionExerciseId);
  return exercise?.sets.find((s) => s.index === index)?.done ?? false;
}

/**
 * Lo que hay que pintar en un set: el servidor, con la marca local encima.
 *
 * La marca local gana siempre. Es lo que acaba de hacer el atleta hace dos
 * segundos; el servidor todavía no se ha enterado, y esperar a que lo haga
 * sería ver la app "deshacer" lo que uno acaba de tocar.
 */
export function resolveSet(
  marks: Record<string, LocalMark>,
  sessionExerciseId: string,
  index: number,
  fromServer: {
    done: boolean;
    loggedWeightKg: number | null;
    loggedReps: string | null;
    loggedRpe: string | null;
    loggedSubSets: string | null;
    loggedLoadNote: string | null;
    skipReason: string | null;
    loggedAt: string | null;
  },
): {
  done: boolean;
  loggedWeightKg: number | null;
  loggedReps: string | null;
  loggedRpe: string | null;
  loggedSubSets: string | null;
  loggedLoadNote: string | null;
  skipReason: string | null;
  loggedAt: string | null;
} {
  const mark = marks[key(sessionExerciseId, index)];
  if (mark === undefined) return fromServer;
  return {
    done: mark.done,
    loggedWeightKg: mark.weightKg,
    loggedReps: mark.reps,
    loggedRpe: mark.rpe,
    loggedSubSets: mark.subSets,
    loggedLoadNote: mark.loadNote,
    skipReason: mark.skipReason,
    loggedAt: mark.loggedAt,
  };
}
