/**
 * Política de autorregulación.
 *
 * Todas las constantes que el prototipo tenía sueltas dentro de las fórmulas
 * viven aquí, con nombre. Cambiar cualquier valor de este archivo cambia los
 * entrenamientos de todos los atletas: sube POLICY_VERSION cuando lo hagas y
 * guárdala junto a cada plan generado, para poder leer el histórico sabiendo
 * con qué reglas se produjo.
 */

import { Aggressiveness } from './types';

/**
 * Versión de las reglas. Formato AAAA.MM.
 * Se persiste en session_exercises.policy_version.
 */
export const POLICY_VERSION = '2026.12';

/**
 * % del 1RM según las repeticiones "posibles" (reps hechas + RIR), de 1 a 12.
 * Es la tabla RPE de Tuchscherer (RTS), la de referencia en powerlifting:
 * `RPE_PERCENT[n - 1]` es el % con el que salen n reps al fallo. Los medios
 * puntos (RPE 8.5 = RIR 1.5) se interpolan en línea recta, que es como está
 * construida la propia tabla.
 *
 * A diferencia de Epley, una sola rep al fallo da exactamente el 100 %: un
 * single a RPE 10 ES el 1RM, no un 3 % menos.
 */
export const RPE_PERCENT: readonly number[] = [
  100, 95.5, 92.2, 89.2, 86.3, 83.7, 81.1, 78.6, 76.2, 73.9, 70.7, 68.0,
];

/**
 * Más allá de la tabla (n > 12, típico en accesorios) se sigue la forma de
 * Epley, w · (1 + n / 30), empalmada con el último valor de la tabla para que
 * la curva no dé un salto en 12.
 */
export const EPLEY_DIVISOR = 30;

/**
 * Multiplicador de los saltos de carga según la agresividad elegida por el
 * atleta. Se aplica sobre el número de "pasos" que el motor decide subir,
 * y el resultado se redondea antes de multiplicar por el incremento.
 */
export const AGGRESSIVENESS_FACTOR: Record<Aggressiveness, number> = {
  [Aggressiveness.Low]: 0.5,
  [Aggressiveness.Medium]: 1,
  [Aggressiveness.High]: 1.5,
};

/** Con dolor articular severo se recorta la carga a este porcentaje. */
export const JOINT_PAIN_LOAD_FACTOR = 0.95;

/** Suelo de hard sets: por mucho que se recorte, nunca se baja de aquí. */
export const MIN_HARD_SETS = 2;

/**
 * Tope de pasos de subida cuando el atleta reporta que el volumen estuvo
 * "Al límite": aunque tuviera holgura de RIR, no se sube más de un escalón.
 */
export const AT_LIMIT_MAX_STEPS = 1;

/** Textos de las explicaciones. Centralizados para no repartir strings por el motor. */
export const REASONS = {
  rirSlack: (lastRir: number, targetRir: number) =>
    `cerraste en RIR ${lastRir} con objetivo ${targetRir}`,
  repCeiling: (repHi: number) => `llegaste al tope de ${repHi} reps`,
  rirOvershoot: 'te pasaste del RIR objetivo, se sostiene la carga',
  jointPain: 'dolor articular alto: se recorta carga y volumen',
  stillSore: 'seguías adolorido: misma carga esta semana',
  noSignal: 'sin señales para mover la carga',
  volumeInsufficient: 'reportaste volumen insuficiente',
  lowPump: 'reportaste pump bajo',
  backOff: (repLo: number) => `back-off: el set previo cayó bajo ${repLo} reps`,
  loadUp: 'subes carga: pasaste el tope del rango',
  fatigueDrop: 'misma carga, −1 rep por fatiga acumulada',
  expectedDrop: 'caída esperada de ~1 rep',
  addedSet: (reason: string) => `set añadido: ${reason}`,
  moreReps: (repLo: number) => `baja un escalón: esta serie pide ${repLo}+ reps`,
} as const;

/** Separador entre motivos acumulados dentro de un mismo plan. */
export const REASON_SEPARATOR = ' · ';
