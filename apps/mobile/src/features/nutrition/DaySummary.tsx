/**
 * El resumen del día: arriba lo comido y la meta, en el centro el anillo de
 * calorías con lo que queda, y debajo las tres macros. Lo usan el atleta
 * (Comida) y el coach (ficha del atleta).
 *
 * El anillo no usa SVG (sería un módulo nativo y otro APK): son dos
 * semicírculos dentro de mitades recortadas que giran (ver ringRotations).
 * Solo se anima el giro, en el hilo de UI: 600 ms ease-out cuando cambia lo
 * comido, para que se vea entrar la comida.
 */

import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import type { MacrosOut } from '@/api/types';
import { EASE_OUT } from '@/lib/motion';
import { type Macros, ringRotations } from '@/lib/nutrition';
import { color, palette, radius, space, type } from '@/theme/tokens';

const SIZE = 190;
const STROKE = 16;

export function DaySummary({
  totals,
  targets,
  forCoach,
}: {
  totals: Macros;
  targets: MacrosOut;
  /** El coach lo ve en tercera persona: "le quedan", no "te quedan". */
  forCoach?: boolean;
}) {
  const left = Math.round(targets.kcal - totals.kcal);
  const over = left < 0;
  return (
    <View style={styles.card}>
      <View style={styles.stats}>
        <MiniStat icon="restaurant-outline" value={Math.round(totals.kcal)} label="Comidas" tint={color.accent} />
        <MiniStat icon="flag-outline" value={targets.kcal} label="Meta" tint={color.textMuted} end />
      </View>

      <View style={styles.ringBox}>
        <CalorieRing progress={targets.kcal > 0 ? totals.kcal / targets.kcal : 0} over={over} />
        <View style={styles.ringCenter} pointerEvents="none">
          <Text style={[styles.left, over && styles.overText]}>{Math.abs(left)}</Text>
          <Text style={styles.leftLabel}>{over ? 'kcal de más' : forCoach ? 'kcal le quedan' : 'kcal te quedan'}</Text>
        </View>
      </View>

      <View style={styles.macros}>
        <MacroBar label="Proteína" value={totals.proteinG} target={targets.proteinG} />
        <MacroBar label="Carbos" value={totals.carbsG} target={targets.carbsG} />
        <MacroBar label="Grasa" value={totals.fatG} target={targets.fatG} />
      </View>
    </View>
  );
}

function MiniStat({
  icon,
  value,
  label,
  tint,
  end,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  label: string;
  tint: string;
  end?: boolean;
}) {
  return (
    <View style={[styles.stat, end && styles.statEnd]}>
      <Ionicons name={icon} size={18} color={tint} />
      <View style={end ? styles.statTextEnd : undefined}>
        <Text style={styles.statValue}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </View>
    </View>
  );
}

function CalorieRing({ progress, over }: { progress: number; over: boolean }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(0);

  useEffect(() => {
    p.set(reduced ? progress : withTiming(progress, { duration: 600, easing: EASE_OUT }));
  }, [progress, reduced, p]);

  // Cada mitad se apaga cuando no le toca: escondido detrás del recorte, el
  // borde de su arco igual dejaba una línea de un píxel por el antialiasing.
  const rightStyle = useAnimatedStyle(() => ({
    opacity: p.get() > 0 ? 1 : 0,
    transform: [{ rotate: `${ringRotations(p.get()).right}deg` }],
  }));
  const leftStyle = useAnimatedStyle(() => ({
    opacity: p.get() > 0.5 ? 1 : 0,
    transform: [{ rotate: `${ringRotations(p.get()).left}deg` }],
  }));

  const arc = [styles.arc, { borderTopColor: over ? color.danger : color.accent, borderRightColor: over ? color.danger : color.accent }];

  return (
    <View style={styles.ring} accessible accessibilityLabel={`${Math.round(Math.min(progress, 9.99) * 100)} % de la meta de calorías`}>
      <View style={styles.track} />
      {/* Mitad derecha: deja ver de 0° a 180°. */}
      <View style={[styles.half, styles.halfRight]}>
        <Animated.View style={[arc, styles.arcInRight, rightStyle]} />
      </View>
      {/* Mitad izquierda: de 180° a 360°. */}
      <View style={[styles.half, styles.halfLeft]}>
        <Animated.View style={[arc, leftStyle]} />
      </View>
    </View>
  );
}

function MacroBar({ label, value, target }: { label: string; value: number; target: number }) {
  const share = target > 0 ? Math.min(value / target, 1) : 0;
  const over = target > 0 && value > target;
  return (
    <View style={styles.macro}>
      <Text style={styles.macroLabel}>{label}</Text>
      <View style={styles.macroTrack}>
        <Animated.View
          style={[styles.macroFill, { width: `${share * 100}%`, backgroundColor: over ? color.danger : color.accent }]}
        />
      </View>
      <Text style={styles.macroValue}>
        {Math.round(value)} / {target} g
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
  },
  stats: { flexDirection: 'row', justifyContent: 'space-between' },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  statEnd: { flexDirection: 'row-reverse' },
  statTextEnd: { alignItems: 'flex-end' },
  statValue: { color: color.text, fontSize: 18, fontWeight: '700' },
  statLabel: { ...type.meta, color: color.textMuted },
  ringBox: { alignSelf: 'center', width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SIZE, height: SIZE },
  track: {
    position: 'absolute',
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: STROKE,
    borderColor: palette.n900,
  },
  half: { position: 'absolute', top: 0, width: SIZE / 2, height: SIZE, overflow: 'hidden' },
  halfRight: { left: SIZE / 2 },
  halfLeft: { left: 0 },
  // Un círculo entero con solo los bordes de arriba y derecha pintados: medio aro.
  arc: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: STROKE,
    borderColor: 'transparent',
  },
  // Dentro de la mitad derecha, el círculo se corre a la izquierda para quedar centrado.
  arcInRight: { left: -SIZE / 2 },
  ringCenter: { alignItems: 'center' },
  left: { color: color.text, fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  overText: { color: color.danger },
  leftLabel: { ...type.label, color: color.textMuted, textAlign: 'center' },
  macros: { flexDirection: 'row', gap: space.md },
  macro: { flex: 1, gap: space.xs, alignItems: 'center' },
  macroLabel: { ...type.meta, color: color.text },
  macroTrack: {
    alignSelf: 'stretch',
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.n900,
    overflow: 'hidden',
  },
  // Absoluta y sin hijos: animar su ancho no mueve nada más.
  macroFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 3,
    transitionProperty: ['width', 'backgroundColor'],
    transitionDuration: 400,
    transitionTimingFunction: 'ease-out',
  },
  macroValue: { ...type.meta, color: color.textMuted },
});
