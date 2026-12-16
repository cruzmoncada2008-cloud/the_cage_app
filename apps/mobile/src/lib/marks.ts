/**
 * Lo que el atleta marcó en un set, y cómo se aplica a la sesión guardada.
 *
 * Vive fuera del store para que lo usen también el widget (que corre sin
 * pantalla) y los tests.
 */

import type { SessionOut } from '@/api/types';

/** Lo que el atleta marcó y todavía no confirmó el servidor. */
export interface LocalMark {
  done: boolean;
  weightKg: number | null;
  reps: string | null;
  rpe: string | null;
  /** Las partes tras la primera en un set con técnica: "4+3". */
  subSets: string | null;
  /** El peso escrito como texto ("banda verde"), con `weightKg` en null. */
  loadNote: string | null;
  /** El set no se hizo, y por qué. */
  skipReason: string | null;
  /** ISO 8601: cuándo se marcó. */
  loggedAt: string | null;
}

/**
 * La sesión con ese set ya marcado.
 *
 * Se aplica a la copia guardada en el teléfono cada vez que se marca algo. Sin
 * esto, cuando la cola sube un set y lo borra, la copia guardada vuelve a
 * decir que ese set está pendiente, y el widget (o la app sin red) lo
 * ofrecería otra vez.
 */
export function applyMark(
  session: SessionOut,
  exerciseId: string,
  index: number,
  mark: LocalMark,
): SessionOut {
  return {
    ...session,
    exercises: session.exercises.map((e) =>
      e.id !== exerciseId
        ? e
        : {
            ...e,
            sets: e.sets.map((s) =>
              s.index !== index
                ? s
                : {
                    ...s,
                    done: mark.done,
                    loggedWeightKg: mark.weightKg,
                    loggedReps: mark.reps,
                    loggedRpe: mark.rpe,
                    loggedSubSets: mark.subSets,
                    loggedLoadNote: mark.loadNote,
                    skipReason: mark.skipReason,
                    loggedAt: mark.loggedAt,
                  },
            ),
          },
    ),
  };
}
