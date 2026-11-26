/**
 * Interruptor de encendido/apagado.
 *
 * El de React Native se ve distinto en cada sistema y no sigue los colores de
 * la app: este desliza el círculo con un muelle y funde el color de la pista.
 */

import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';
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

export function Toggle({ value, onChange, label }: Props) {
  const on = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(on, {
      toValue: value ? 1 : 0,
      friction: 6,
      tension: 120,
      // Anima colores: el driver nativo no puede.
      useNativeDriver: false,
    }).start();
  }, [value, on]);

  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      hitSlop={8}
    >
      <Animated.View
        style={[
          styles.track,
          {
            backgroundColor: on.interpolate({
              inputRange: [0, 1],
              outputRange: [color.bgSunken, color.accent],
            }),
            borderColor: on.interpolate({
              inputRange: [0, 1],
              outputRange: [color.border, color.accent],
            }),
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: on.interpolate({
                inputRange: [0, 1],
                outputRange: [palette.n500, color.onAccent],
              }),
              transform: [
                {
                  translateX: on.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, W - THUMB - PAD * 2 - 2],
                  }),
                },
                // Se estira un poco a mitad de camino, como si lo arrastraras.
                {
                  scaleX: on.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [1, 1.25, 1],
                    extrapolate: 'clamp',
                  }),
                },
              ],
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: W,
    height: H,
    borderRadius: H / 2,
    borderWidth: 1,
    padding: PAD,
    justifyContent: 'center',
  },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2 },
});
