/**
 * Movimiento y vibración de la app, en un solo sitio.
 *
 * Todo corre en el hilo de UI con Reanimated: el JS de la sesión (sync, SQLite,
 * re-renders) no puede trabar una animación mientras el atleta marca sets.
 *
 * La regla de cuánto animar sale de cuántas veces se ve:
 * - decenas de veces por sesión (marcar un set, pulsar): casi imperceptible, ≤150 ms;
 * - de vez en cuando (hojas, el descanso, completar un ejercicio): animación normal;
 * - una vez por sesión (terminar el entreno): aquí va el lucimiento.
 * Con "reducir movimiento" en el sistema, las animaciones de entrada y los
 * springs se apagan solos (ReduceMotion.System es el valor por defecto).
 */

import * as Haptics from 'expo-haptics';
import { Easing, FadeInDown, Keyframe } from 'react-native-reanimated';

/** Salida fuerte: para todo lo que entra o sale. Nunca `ease-in` en la UI. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
/** La curva de las hojas de iOS. */
export const EASE_SHEET = Easing.bezier(0.32, 0.72, 0, 1);

/** Momentum: dónde acabaría el dedo si siguiera frenando (forma de Apple). */
export function project(velocity: number, decelerationRate = 0.998): number {
  'worklet';
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Cuanto más se pasa del borde, menos sigue el elemento al dedo. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  'worklet';
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

// ── Entradas (layout animations). Fuera de los componentes: un builder dentro
// del render se reconstruye en cada render. ───────────────────────────────────

/** Un valor que cambia y se confirma (el ✓, la X, las reps): 150 ms. */
export const SWAP_IN = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.85 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
}).duration(150);

/** El set siguiente llega desde donde avanza la sesión: la derecha. */
export const NEXT_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: 16 }] },
  100: { opacity: 1, transform: [{ translateX: 0 }], easing: EASE_OUT },
}).duration(200);

/** Tarjetas que aparecen (descanso, feedback, fin): suben un poco. */
export const CARD_IN = FadeInDown.duration(250).easing(EASE_OUT);

/** El resumen del entreno: lo único con presupuesto para lucirse. */
export const SUMMARY_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 24 }, { scale: 0.95 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: EASE_OUT },
}).duration(300);

// ── Vibración ────────────────────────────────────────────────────────────────
// Una por evento con sentido, en el mismo instante que lo visual y nunca como
// único aviso: en muchos Android no se nota y mucha gente la tiene apagada.

const safe = (p: Promise<void>) => void p.catch(() => {});

export const haptic = {
  /** Un valor avanza un paso: reps ±1, cruzar el umbral de un deslizamiento. */
  step: () => safe(Haptics.selectionAsync()),
  /** Algo se confirma: un set registrado, una hoja que vuelve a su sitio. */
  commit: () => safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** Un set que no se hizo: se confirma, pero no es un logro. */
  skip: () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  /** Ejercicio completo, entreno terminado, avisos activados. */
  success: () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Falta algo para poder guardar. */
  error: () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
};
