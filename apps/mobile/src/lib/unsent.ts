/**
 * Lo que el atleta hizo en este teléfono y el servidor todavía no tiene.
 *
 * Al reabrir la app sin red se pinta la sesión cacheada, que es la foto del
 * servidor de antes de entrenar. Sin esto, los sets marcados en el sótano
 * "desaparecían" de la pantalla aunque siguieran en la cola esperando subir.
 */

import type { FeedbackIn, SetLogIn } from '@/api/types';

export interface UnsentRow {
  kind: 'sets' | 'feedback' | 'complete' | 'meal_upsert' | 'meal_delete' | 'weight' | 'nutri';
  payload: unknown;
}

export interface Unsent {
  /** Por `${sessionExerciseId}:${index}`; el último envío de cada set gana. */
  sets: Record<string, SetLogIn>;
  feedback: Record<string, boolean>;
  completed: boolean;
}

/** Las filas tienen que venir en orden de la cola (id ascendente). */
export function unsentFor(rows: UnsentRow[], sessionId: string): Unsent {
  const out: Unsent = { sets: {}, feedback: {}, completed: false };
  for (const row of rows) {
    const p = row.payload as { sessionId?: string; sets?: SetLogIn[]; body?: FeedbackIn };
    if (p.sessionId !== sessionId) continue;
    if (row.kind === 'sets') {
      for (const s of p.sets ?? []) out.sets[`${s.sessionExerciseId}:${s.index}`] = s;
    } else if (row.kind === 'feedback' && p.body !== undefined) {
      out.feedback[p.body.sessionExerciseId] = true;
    } else if (row.kind === 'complete') {
      out.completed = true;
    }
  }
  return out;
}
