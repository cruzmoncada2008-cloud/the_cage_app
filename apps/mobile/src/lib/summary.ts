/**
 * El resumen que se ve al terminar el entreno.
 *
 * Se calcula en el teléfono con lo que hay en pantalla: tiene que salir aunque
 * el gimnasio no tenga cobertura y el cierre se quede en la cola.
 */

interface SummarySet {
  done: boolean;
  targetWeightKg: number | null;
  targetReps: number | null;
  loggedWeightKg: number | null;
  loggedReps: string | null;
  /** El peso escrito como texto ("banda verde"): ese set no suma tonelaje. */
  loggedLoadNote?: string | null;
  /** ISO 8601: cuándo lo marcó el atleta. */
  loggedAt: string | null;
}

export interface SessionSummary {
  tonnageKg: number;
  /** Series hechas por músculo, en el orden del entreno. Sin básicos. */
  muscles: { muscle: string; sets: number }[];
  /** Minutos estimados, o null si no hay ningún set con hora. */
  minutes: number | null;
}

/**
 * Si se abrió el día más de esto antes del primer set, la apertura no cuenta
 * como inicio: el atleta lo abrió en casa o el día anterior.
 */
const MAX_LEAD_MS = 30 * 60 * 1000;

export function sessionSummary(
  exercises: { muscle: string; sets: SummarySet[] }[],
  startedAt: string | null,
): SessionSummary {
  let tonnageKg = 0;
  const perMuscle = new Map<string, number>();
  const times: number[] = [];

  for (const { muscle, sets } of exercises) {
    for (const s of sets) {
      if (!s.done) continue;
      const kg = s.loggedLoadNote != null ? null : (s.loggedWeightKg ?? s.targetWeightKg);
      const parsed = Number.parseInt(s.loggedReps ?? '', 10);
      const reps = Number.isFinite(parsed) ? parsed : (s.targetReps ?? 0);
      if (kg !== null) tonnageKg += kg * reps;
      // Los básicos no son un músculo: su volumen lo lleva el coach aparte.
      if (muscle !== 'BASICOS') perMuscle.set(muscle, (perMuscle.get(muscle) ?? 0) + 1);
      const t = s.loggedAt === null ? NaN : Date.parse(s.loggedAt);
      if (Number.isFinite(t)) times.push(t);
    }
  }

  let minutes: number | null = null;
  if (times.length > 0) {
    const first = Math.min(...times);
    const last = Math.max(...times);
    const opened = startedAt === null ? NaN : Date.parse(startedAt);
    // Desde que abrió el día (si fue justo antes de entrenar: incluye el
    // calentamiento) o, si no, desde el primer set; hasta el último set.
    const start = Number.isFinite(opened) && opened <= first && first - opened <= MAX_LEAD_MS ? opened : first;
    minutes = Math.max(1, Math.round((last - start) / 60000));
  }

  return {
    tonnageKg: Math.round(tonnageKg),
    muscles: [...perMuscle].map(([muscle, sets]) => ({ muscle, sets })),
    minutes,
  };
}

/** "1 h 05 min" o "48 min". */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}
