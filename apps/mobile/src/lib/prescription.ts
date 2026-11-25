/** "8-12" o "6" a partir del rango de reps de la semana; null si no llegó. */
export function repsLabel(lo: number | null | undefined, hi: number | null | undefined): string | null {
  if (lo == null || hi == null) return null;
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
}

/** "2:30" a partir de segundos. */
export function formatRest(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
