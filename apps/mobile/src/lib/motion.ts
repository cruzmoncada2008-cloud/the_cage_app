/**
 * Las animaciones de la app, en un solo sitio.
 *
 * Todas son de muelle y van en el driver nativo (escala, posición, opacidad):
 * no compiten con la lógica de la sesión por el hilo de JS mientras el atleta
 * marca sets. Si el sistema tiene "reducir movimiento", no se anima nada.
 */

import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((v) => {
    reduceMotion = v;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
  reduceMotion = v;
});

function spring(value: Animated.Value, toValue: number, friction = 6, tension = 140) {
  return Animated.spring(value, { toValue, friction, tension, useNativeDriver: true });
}

/**
 * Un "pop" de escala cada vez que `trigger` cambia a un valor no nulo.
 * No salta al montar: lo que ya estaba hecho al abrir la sesión no celebra.
 */
export function usePop(trigger: unknown, peak = 1.18): Animated.Value {
  const scale = useRef(new Animated.Value(1)).current;
  const prev = useRef(trigger);

  useEffect(() => {
    if (prev.current === trigger) return;
    prev.current = trigger;
    if (trigger == null || trigger === false || reduceMotion) return;
    scale.setValue(0.85);
    Animated.sequence([
      Animated.timing(scale, { toValue: peak, duration: 110, useNativeDriver: true }),
      spring(scale, 1, 4, 160),
    ]).start();
  }, [trigger, peak, scale]);

  return scale;
}

/** Un destello que sube y se apaga cuando `trigger` cambia a no nulo (0 → 1 → 0). */
export function useFlash(trigger: unknown): Animated.Value {
  const flash = useRef(new Animated.Value(0)).current;
  const prev = useRef(trigger);

  useEffect(() => {
    if (prev.current === trigger) return;
    prev.current = trigger;
    if (trigger == null || trigger === false || reduceMotion) return;
    flash.setValue(1);
    Animated.timing(flash, { toValue: 0, duration: 650, useNativeDriver: true }).start();
  }, [trigger, flash]);

  return flash;
}

/**
 * Entrada: aparece deslizándose cada vez que cambia `key` (también al montar).
 * Devuelve el estilo listo para un Animated.View.
 */
export function useEnter(key: unknown, from: { x?: number; y?: number } = { x: 28 }) {
  const t = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;

  useEffect(() => {
    if (key == null) return;
    if (reduceMotion) {
      t.setValue(1);
      return;
    }
    t.setValue(0);
    spring(t, 1, 8, 90).start();
  }, [key, t]);

  return {
    opacity: t,
    transform: [
      { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [from.x ?? 0, 0] }) },
      { translateY: t.interpolate({ inputRange: [0, 1], outputRange: [from.y ?? 0, 0] }) },
    ],
  };
}

/** Sacudida lateral, para "esto no vale": un campo obligatorio vacío. */
export function useShake(): [Animated.Value, () => void] {
  const x = useRef(new Animated.Value(0)).current;
  const shake = () => {
    if (reduceMotion) return;
    x.setValue(0);
    Animated.sequence(
      [10, -9, 7, -5, 3, 0].map((toValue) =>
        Animated.timing(x, { toValue, duration: 45, useNativeDriver: true }),
      ),
    ).start();
  };
  return [x, shake];
}

/** Hundirse al pulsar y rebotar al soltar. Para los botones grandes. */
export function usePressScale(depth = 0.94) {
  const scale = useRef(new Animated.Value(1)).current;
  return {
    scale,
    onPressIn: () => {
      if (!reduceMotion) spring(scale, depth, 8, 300).start();
    },
    onPressOut: () => {
      if (!reduceMotion) spring(scale, 1, 4, 180).start();
    },
  };
}
