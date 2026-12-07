/**
 * Aritmética compartida del motor.
 *
 * CUIDADO AL PORTAR A PYTHON: Math.round de JavaScript redondea .5 hacia
 * +infinito (half-up), mientras que round() de Python usa banker's rounding
 * (half-to-even): Math.round(2.5) === 3 pero round(2.5) == 2. El port debe
 * usar Decimal con ROUND_HALF_UP, no round(). Los casos golden de
 * golden/cases.json cubren exactamente esta diferencia.
 */

import { EPLEY_DIVISOR, RPE_PERCENT } from './policy';

/** Acota v al intervalo [min, max]. */
export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Redondea half-up a JS. Equivalente a Math.round para valores positivos. */
export function roundHalfUp(v: number): number {
  return Math.round(v);
}

/**
 * Redondea v al múltiplo de `increment` más cercano.
 * Sirve para que una carga siempre sea montable con el material disponible
 * (mancuernas de 2.5 kg, placas de cable de 1.25 kg…).
 *
 * El factor 1e6 corrige el error de coma flotante de 27.5 / 1.25 y similares.
 */
export function roundTo(v: number, increment: number): number {
  if (increment <= 0) throw new RangeError('increment debe ser > 0');
  const rounded = roundHalfUp(v / increment) * increment;
  return Math.round(rounded * 1e6) / 1e6;
}

/**
 * % del 1RM con el que salen `n` reps al fallo (n = reps + RIR, admite
 * decimales). Tabla RPE hasta 12; por encima, Epley empalmado en 12.
 */
export function percentOf1rm(n: number): number {
  // Los índices siempre caen dentro de la tabla: x está en [1, top).
  const pct = (reps: number) => RPE_PERCENT[reps - 1]!;
  const top = RPE_PERCENT.length;
  const x = Math.max(1, n);
  if (x >= top) {
    return (pct(top) * (1 + top / EPLEY_DIVISOR)) / (1 + x / EPLEY_DIVISOR);
  }
  const i = Math.floor(x);
  return pct(i) + (pct(i + 1) - pct(i)) * (x - i);
}

/**
 * 1RM estimado: peso / % del 1RM que corresponde a reps + RIR.
 *
 * `repCurve` es la curva del ejercicio. 1 = el movimiento de competición. Una
 * variante en la que cada rep cuesta más (pausa larga, tempo) lleva > 1: cada
 * rep por encima de la primera cuenta como `repCurve` reps. Un single al fallo
 * sigue siendo el 1RM de ESA variante, con cualquier curva.
 */
export function e1rm(weightKg: number, reps: number, rir: number, repCurve = 1): number {
  const n = 1 + (Number(reps) + Number(rir) - 1) * repCurve;
  return (weightKg * 100) / percentOf1rm(n);
}
