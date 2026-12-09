/**
 * Selector segmentado: una píldora que se desliza hasta la opción elegida.
 *
 * Se mide cada opción una vez (onLayout) y después solo se animan transform y
 * ancho de la píldora, que es absoluta y sin hijos: no mueve nada más y
 * conserva el radio. ease-in-out porque se desplaza por la pantalla, no entra
 * ni sale. La vibración va en el toque, no cuando la píldora llega.
 */

import { useEffect, useState } from 'react';
import { type LayoutRectangle, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { haptic } from '@/lib/motion';
import { color, palette, radius } from '@/theme/tokens';

const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  columns,
}: {
  options: { value: T; label: string }[];
  /** null = nada elegido todavía: la píldora no se muestra. */
  value: T | null;
  onChange: (v: T) => void;
  /** Para lectores de pantalla. */
  label: string;
  /** Opciones por fila. Sin esto, todas en una sola fila. */
  columns?: number;
}) {
  const [layouts, setLayouts] = useState<Partial<Record<T, LayoutRectangle>>>({});
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const w = useSharedValue(0);
  const h = useSharedValue(0);
  const shown = useSharedValue(0);

  useEffect(() => {
    const l = value === null ? undefined : layouts[value];
    if (!l) return;
    const first = shown.get() === 0;
    // La primera vez aparece en su sitio, sin viajar desde la izquierda.
    const t = (to: number) => (first || reduced ? to : withTiming(to, { duration: 250, easing: EASE_IN_OUT }));
    x.set(t(l.x));
    y.set(t(l.y));
    w.set(t(l.width));
    h.set(t(l.height));
    shown.set(withTiming(1, { duration: 150 }));
  }, [value, layouts, x, y, w, h, shown, reduced]);

  const pill = useAnimatedStyle(() => ({
    opacity: shown.get(),
    transform: [{ translateX: x.get() }, { translateY: y.get() }],
    width: w.get(),
    height: h.get(),
  }));

  return (
    <View
      style={[styles.track, columns !== undefined && styles.wrap]}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      <Animated.View pointerEvents="none" style={[styles.pill, pill]} />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            onLayout={(e) => {
              const l = e.nativeEvent.layout;
              setLayouts((prev) => ({ ...prev, [o.value]: l }));
            }}
            onPress={() => {
              if (active) return;
              haptic.step();
              onChange(o.value);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            hitSlop={4}
            style={[styles.option, columns !== undefined && { flex: 0, width: `${100 / columns}%` }]}
          >
            <Text
              style={[styles.text, active && styles.textActive]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    padding: 4,
    borderRadius: radius.card,
    backgroundColor: palette.n900,
    borderWidth: 1,
    borderColor: color.border,
  },
  wrap: { flexWrap: 'wrap' },
  // Absoluta y sin hijos: su ancho y alto se animan sin mover nada más.
  pill: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: radius.card - 3,
    backgroundColor: color.accent,
  },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, paddingHorizontal: 4 },
  text: { color: color.textMuted, fontSize: 14, fontWeight: '600' },
  textActive: { color: color.onAccent },
});
