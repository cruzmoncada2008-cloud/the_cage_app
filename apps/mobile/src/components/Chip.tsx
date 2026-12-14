import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { chipStyle, radius, space } from '@/theme/tokens';

interface Props {
  label: string;
  active: boolean;
  onPress: () => void;
}

/**
 * Chip seleccionable. El patrón visual más repetido de la app.
 *
 * Se hunde un 3 % al tocarlo, como `PressScale`, y el color cambia en 150 ms al
 * activarse: se pulsa decenas de veces, así que nada más largo que eso.
 */
export const Chip = memo(function Chip({ label, active, onPress }: Props) {
  const s = chipStyle(active);
  const [pressed, setPressed] = useState(false);
  const reduced = useReducedMotion();
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      pressRetentionOffset={16}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Animated.View
        style={[
          styles.chip,
          !reduced && styles.motion,
          { backgroundColor: s.backgroundColor, borderColor: s.borderColor },
          pressed && (reduced ? styles.pressedReduced : styles.pressed),
        ]}
      >
        <Text style={[styles.label, { color: s.color }]}>{label}</Text>
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  chip: {
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderRadius: radius.chip,
    transform: [{ scale: 1 }],
  },
  motion: {
    transitionProperty: ['transform', 'backgroundColor', 'borderColor'],
    transitionDuration: '150ms',
    transitionTimingFunction: 'ease-out', // Reanimated CSS: solo nombres predefinidos o cubicBezier(); el texto 'cubic-bezier(...)' revienta la pantalla.
  },
  pressed: { transform: [{ scale: 0.97 }] },
  // Con "reducir movimiento" no se escala: basta con un leve cambio de opacidad.
  pressedReduced: { opacity: 0.7 },
  label: { fontSize: 13, fontWeight: '500' },
});
