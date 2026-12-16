/**
 * La sesión de hoy, con las marcas locales encima, en la forma que necesita el
 * widget. La usan la app abierta (`sync.ts`) y el widget sin pantalla
 * (`taskHandler.tsx`), para que los dos pinten exactamente lo mismo.
 */

import type { SessionOut } from '@/api/types';
import { readCachedSession, readRestSeconds, readUnit } from '@/db';
import type { LocalMark } from '@/lib/marks';
import { techniqueOf } from '@/lib/technique';
import { unsentFor } from '@/lib/unsent';
import { type AppSession, type WidgetExercise, focusOf } from '@/lib/widget';
import { marksOf, resolveSet } from '@/stores/workout';
import { unsentRows } from '@/sync/queue';

export async function appSessionOf(
  session: SessionOut,
  marks: Record<string, LocalMark>,
): Promise<AppSession> {
  const exercises: WidgetExercise[] = session.exercises.map((e) => ({
    id: e.id,
    name: e.name,
    restSeconds: e.restSeconds,
    targetRir: e.targetRir ?? null,
    repLo: e.repLo ?? null,
    repHi: e.repHi ?? null,
    technique: techniqueOf(e) !== null,
    lastWeightKg: e.exercise?.last.weightKg ?? null,
    sets: e.sets.map((s) => {
      const r = resolveSet(marks, e.id, s.index, {
        done: s.done,
        loggedWeightKg: s.loggedWeightKg,
        loggedReps: s.loggedReps,
        loggedRpe: s.loggedRpe ?? null,
        loggedSubSets: s.loggedSubSets ?? null,
        loggedLoadNote: s.loggedLoadNote ?? null,
        skipReason: s.skipReason ?? null,
        loggedAt: s.loggedAt ?? null,
      });
      return {
        index: s.index,
        backoff: s.backoff,
        targetWeightKg: s.targetWeightKg,
        targetReps: s.targetReps,
        repLo: s.repLo ?? null,
        repHi: s.repHi ?? null,
        done: r.done,
        skipReason: r.skipReason,
        loggedWeightKg: r.loggedWeightKg,
        loggedReps: r.loggedReps,
      };
    }),
  }));

  const [unit, restOverride] = await Promise.all([readUnit(), readRestSeconds()]);

  return {
    weekNumber: session.weekNumber,
    dayNumber: session.dayNumber,
    dayLabel: session.dayLabel,
    isDeload: session.isDeload,
    sets: exercises.flatMap((e) =>
      e.sets.map((s) => ({ done: s.done, skipped: s.skipReason !== null })),
    ),
    focus: focusOf(exercises, session.id, unit, restOverride),
  };
}

/**
 * Lo mismo, leyendo del teléfono: la sesión guardada y lo que sigue en la cola.
 * Es lo que tiene el widget cuando la app está cerrada.
 */
export async function storedAppSession(
  sessionId: string,
): Promise<{ session: SessionOut; app: AppSession } | null> {
  const session = await readCachedSession<SessionOut>(sessionId);
  if (session === null) return null;
  const rows = await unsentRows().catch(() => []);
  const app = await appSessionOf(session, marksOf(unsentFor(rows, sessionId)));
  return { session, app };
}
