/**
 * Regla horizontal para elegir un número deslizando: altura, peso.
 *
 * El desplazamiento vive en el hilo de UI (useAnimatedScrollHandler). React
 * solo se entera cuando el centro cruza una marca —una vez por marca, no por
 * cuadro—, y en ese mismo instante vibra como el tope de un selector. La
 * regla se ajusta a cada marca al soltar (snapToInterval), así que el valor
 * siempre es exacto.
 */

import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { haptic } from '@/lib/motion';
import { rulerIndex, rulerValue } from '@/lib/nutrition';
import { color } from '@/theme/tokens';

/** Separación entre marcas, en dp. */
const TICK = 12;

export function RulerPicker({
  min,
  max,
  step,
  initial,
  unit,
  majorEvery,
  onChange,
}: {
  min: number;
  max: number;
  step: number;
  /** Desde dónde arranca (si es null, desde `min`). */
  initial: number | null;
  unit: string;
  /** Cada cuántas marcas va una larga con número. */
  majorEvery: number;
  onChange: (value: number) => void;
}) {
  const count = Math.round((max - min) / step) + 1;
  const startIndex = rulerIndex(initial ?? min, min, step, count);
  const [index, setIndex] = useState(startIndex);
  const [width, setWidth] = useState(0);
  const x = useSharedValue(startIndex * TICK);

  const onScroll = useAnimatedScrollHandler((e) => {
    x.set(e.contentOffset.x);
  });

  const pick = (i: number) => {
    setIndex(i);
    haptic.step();
    onChange(rulerValue(i, min, step));
  };

  // Solo cuando cambia la marca del centro: un salto al hilo de JS por marca.
  useAnimatedReaction(
    () => Math.min(count - 1, Math.max(0, Math.round(x.get() / TICK))),
    (i, prev) => {
      if (prev !== null && i !== prev) scheduleOnRN(pick, i);
    },
  );

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const value = rulerValue(index, min, step);

  return (
    <View style={styles.wrap}>
      <View style={styles.readout} accessible accessibilityLabel={`${value} ${unit}`}>
        <Text style={styles.value}>{Number.isInteger(value) ? value : value.toFixed(1)}</Text>
        <Text style={styles.unit}>{unit}</Text>
      </View>

      <View style={styles.ruler} onLayout={onLayout}>
        {width > 0 ? (
          <Animated.ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            snapToInterval={TICK}
            decelerationRate="fast"
            onScroll={onScroll}
            scrollEventThrottle={16}
            contentOffset={{ x: startIndex * TICK, y: 0 }}
            contentContainerStyle={{ paddingHorizontal: width / 2 - TICK / 2 }}
          >
            {Array.from({ length: count }, (_, i) => {
              const major = i % majorEvery === 0;
              return (
                <View key={i} style={styles.tickBox}>
                  <View style={[styles.tick, major && styles.tickMajor]} />
                  {major ? (
                    <Text style={styles.tickLabel} numberOfLines={1}>
                      {rulerValue(i, min, step)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </Animated.ScrollView>
        ) : null}
        {/* La aguja del centro: lo que queda debajo es el valor. */}
        <View pointerEvents="none" style={styles.needle} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12, alignItems: 'center' },
  readout: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  value: { color: color.text, fontSize: 48, fontWeight: '800', letterSpacing: -1 },
  unit: { color: color.textMuted, fontSize: 18, fontWeight: '600' },
  ruler: { height: 76, alignSelf: 'stretch', justifyContent: 'center' },
  tickBox: { width: TICK, alignItems: 'center', height: 76 },
  tick: { width: 2, height: 18, marginTop: 10, borderRadius: 1, backgroundColor: color.border },
  tickMajor: { height: 34, backgroundColor: color.textMuted },
  // Absoluta: más ancha que la marca y centrada bajo ella.
  tickLabel: { position: 'absolute', top: 50, left: (TICK - 40) / 2, width: 40, textAlign: 'center', color: color.textMuted, fontSize: 11 },
  needle: {
    position: 'absolute',
    left: '50%',
    marginLeft: -2,
    top: 2,
    width: 4,
    height: 48,
    borderRadius: 2,
    backgroundColor: color.accent,
  },
});
