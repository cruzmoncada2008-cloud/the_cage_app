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
import {
  Easing,
  FadeIn,
  FadeInDown,
  Keyframe,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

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

/** Un texto que cambia (ayuda, error): fundido corto que explica el cambio. */
export const HELP_IN = FadeIn.duration(150);

/** Las hermanas se corren a cerrar el hueco de una que se fue (o abrir el de una nueva). */
export const CARD_MOVE = LinearTransition.duration(200).easing(EASE_OUT);

/** Secciones que entran escalonadas al abrir una pantalla que se abre de vez en cuando. */
export const stagger = (i: number) => FadeInDown.duration(250).delay(i * 50).easing(EASE_OUT);

/**
 * Una barra de gráfica que crece desde su base la primera vez que se pinta.
 * Escala, no ancho ni alto: eso re-maqueta la fila entera en cada frame. Con
 * un pequeño escalonado, tope de 10 barras para que la última no tarde.
 *
 * La escala va desde el centro: en una entrada, Reanimated no respeta el
 * `transformOrigin` del estilo (en el teléfono crecían desde la mitad). Por
 * eso la barra arranca desplazada media longitud hacia su base y el
 * desplazamiento se va a cero con la misma curva que la escala: la base no se
 * mueve. Necesita la longitud real en px.
 *
 * Se guardan en caché: un builder dentro del render se reconstruiría en cada
 * render, y las longitudes de una gráfica se repiten.
 */
function makeGrow(axis: 'x' | 'y', i: number, len: number) {
  // Translate primero: si fuera después de la escala, también se escalaría.
  return new Keyframe(
    axis === 'y'
      ? {
          0: { opacity: 0, transform: [{ translateY: len / 2 }, { scaleY: 0 }] },
          100: { opacity: 1, transform: [{ translateY: 0 }, { scaleY: 1 }], easing: EASE_OUT },
        }
      : {
          0: { opacity: 0, transform: [{ translateX: -len / 2 }, { scaleX: 0 }] },
          100: { opacity: 1, transform: [{ translateX: 0 }, { scaleX: 1 }], easing: EASE_OUT },
        },
  )
    .duration(300)
    .delay(Math.min(i, 10) * 20);
}
const grown = new Map<string, ReturnType<typeof makeGrow>>();
function grow(axis: 'x' | 'y', i: number, length: number) {
  const len = Math.round(length);
  const key = `${axis}${len}-${Math.min(i, 10)}`;
  let k = grown.get(key);
  if (k === undefined) {
    k = makeGrow(axis, i, len);
    grown.set(key, k);
  }
  return k;
}
/** Barra vertical (columna) de `height` px: crece hacia arriba desde su base. */
export const barIn = (i: number, height: number) => grow('y', i, height);
/** Barra horizontal (fila) de `width` px: crece hacia la derecha desde su base. */
export const barInX = (i: number, width: number) => grow('x', i, width);



/** Un disco que se monta en la barra: entra desde la manga, 6 px, en 150 ms. */
export const PLATE_IN = new Keyframe({
  0: { opacity: 0, transform: [{ translateX: 6 }] },
  100: { opacity: 1, transform: [{ translateX: 0 }], easing: EASE_OUT },
}).duration(150);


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

/**
 * El "tiembla" de un bloque con algo mal: corto y sin rebote al final. Vibra
 * con `haptic.error` en el mismo instante. Devuelve el estilo para el bloque y
 * la función que lo dispara.
 */
export function useShake() {
  const x = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const shake = () => {
    haptic.error();
    x.set(withSequence(...[10, -9, 7, -5, 3, 0].map((v) => withTiming(v, { duration: 45, easing: EASE_OUT }))));
  };
  return [style, shake] as const;
}
