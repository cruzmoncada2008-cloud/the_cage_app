/**
 * Interruptor de encendido/apagado.
 *
 * El de React Native se ve distinto en cada sistema y no sigue los colores de
 * la app. Este desliza el círculo y cambia el color en 150 ms, sin rebote: es
 * un ajuste, se toca poco y no tiene nada que celebrar. Un toque de vibración
 * confirma el cambio de estado.
 */

import { Pressable, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { haptic } from '@/lib/motion';
import { color, palette } from '@/theme/tokens';

interface Props {
  value: boolean;
  onChange: (value: boolean) => void;
  label: string;
}

const W = 52;
const H = 30;
const THUMB = 24;
const PAD = (H - THUMB) / 2;
/** Recorrido del círculo dentro de la pista (descontado el borde). */
const TRAVEL = W - THUMB - PAD * 2 - 2;

export function Toggle({ value, onChange, label }: Props) {
  return (
    <Pressable
      onPress={() => {
        haptic.step();
        onChange(!value);
      }}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      hitSlop={8}
    >
      <Animated.View style={[styles.track, value && styles.trackOn]}>
        <Animated.View style={[styles.thumb, value && styles.thumbOn]} />
      </Animated.View>
    </Pressable>
  );
}

const TRANSITION = {
  transitionDuration: '150ms',
  transitionTimingFunction: 'ease-out', // Reanimated CSS: solo nombres predefinidos o cubicBezier(); el texto 'cubic-bezier(...)' revienta la pantalla.
} as const;

const styles = StyleSheet.create({
  track: {
    width: W,
    height: H,
    borderRadius: H / 2,
    borderWidth: 1,
    padding: PAD,
    justifyContent: 'center',
    backgroundColor: color.bgSunken,
    borderColor: color.border,
    transitionProperty: ['backgroundColor', 'borderColor'],
    ...TRANSITION,
  },
  trackOn: { backgroundColor: color.accent, borderColor: color.accent },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: palette.n500,
    transform: [{ translateX: 0 }],
    transitionProperty: ['transform', 'backgroundColor'],
    ...TRANSITION,
  },
  thumbOn: { backgroundColor: color.onAccent, transform: [{ translateX: TRAVEL }] },
});
