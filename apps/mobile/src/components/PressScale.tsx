/**
 * Un Pressable que se hunde un 3 % al pulsar.
 *
 * Se ve en cuanto el dedo toca (no al soltar: esperar al final del toque se
 * siente muerto) y dura 120 ms, dentro del presupuesto de algo que se pulsa
 * decenas de veces por sesión. Es una transición CSS de Reanimated: corre en
 * el hilo de UI y no necesita ningún valor compartido.
 */

import { type ReactNode, useState } from 'react';
import { Pressable, type PressableProps, type StyleProp, StyleSheet, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

interface Props extends Omit<PressableProps, 'style' | 'children'> {
  /** Estilo del botón (fondo, borde, tamaño). Lo lleva la capa que se escala. */
  style?: StyleProp<ViewStyle>;
  /** Estilo del contenedor: flex, alineación dentro de una fila. */
  containerStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

export function PressScale({ style, containerStyle, children, onPressIn, onPressOut, ...rest }: Props) {
  const [pressed, setPressed] = useState(false);
  const reduced = useReducedMotion();

  return (
    <Pressable
      {...rest}
      style={containerStyle}
      pressRetentionOffset={16}
      onPressIn={(e) => {
        setPressed(true);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        onPressOut?.(e);
      }}
    >
      <Animated.View style={[styles.base, style, pressed && !reduced && styles.pressed]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    transform: [{ scale: 1 }],
    transitionProperty: 'transform',
    transitionDuration: '120ms',
    transitionTimingFunction: 'ease-out', // Reanimated CSS: solo nombres predefinidos o cubicBezier(); el texto 'cubic-bezier(...)' revienta la pantalla.
  },
  pressed: { transform: [{ scale: 0.97 }] },
});
