/** "8-12" o "6" a partir del rango de reps de la semana; null si no llegó. */
export function repsLabel(lo: number | null | undefined, hi: number | null | undefined): string | null {
  if (lo == null || hi == null) return null;
  return lo === hi ? `${lo}` : `${lo}-${hi}`;
}

/**
 * "Set 2 de 4", o "Top set" / "Back-off 1 de 3" cuando el ejercicio lleva
 * back-offs: el top set es la serie pesada de pocas reps y los back-offs las
 * de detrás, con menos peso y más reps.
 */
export function setLabel(sets: readonly { index: number; backoff: boolean }[], index: number): string {
  const set = sets.find((s) => s.index === index);
  if (set === undefined || !sets.some((s) => s.backoff)) return `Set ${index + 1} de ${sets.length}`;
  const group = sets.filter((s) => s.backoff === set.backoff);
  const name = set.backoff ? 'Back-off' : 'Top set';
  return group.length === 1 ? name : `${name} ${group.indexOf(set) + 1} de ${group.length}`;
}

/** "2:30" a partir de segundos. */
export function formatRest(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
