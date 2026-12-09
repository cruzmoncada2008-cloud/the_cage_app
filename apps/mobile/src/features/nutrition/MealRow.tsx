/**
 * Una comida del día. Se borra deslizándola a la izquierda: basta un golpe
 * corto (decide la velocidad, no solo la distancia). Mantener presionado
 * hace lo mismo con confirmación, para quien no hace gestos o usa lector de
 * pantalla.
 */

import { useMemo } from 'react';
import { Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  FadeIn,
  LinearTransition,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';

import { EASE_OUT, haptic, project } from '@/lib/motion';
import type { LocalMeal } from '@/lib/nutrition';
import { color, space } from '@/theme/tokens';

const WIDTH = Dimensions.get('window').width;
/** Más allá de esto (contando la inercia del dedo), la fila se va. */
const THRESHOLD = 120;

// Fuera del componente: un builder dentro del render se reconstruye cada vez.
const ROW_IN = FadeIn.duration(200).easing(EASE_OUT);
/** Cerrar el hueco que deja una fila borrada es trabajo de la lista, no de la fila. */
const ROW_CLOSE = LinearTransition.duration(200).easing(EASE_OUT);

export function MealRow({
  meal,
  onDelete,
  onAskDelete,
}: {
  meal: LocalMeal;
  /** Borrar ya: el deslizamiento ES la confirmación. */
  onDelete: (meal: LocalMeal) => void;
  /** Mantener presionado: pregunta antes de borrar. */
  onAskDelete: (meal: LocalMeal) => void;
}) {
  const x = useSharedValue(0);
  const startX = useSharedValue(0);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        // Sin eje declarado, el gesto le roba el scroll vertical a la lista.
        .activeOffsetX([-10, 10])
        .failOffsetY([-12, 12])
        .onStart(() => {
          cancelAnimation(x);
          startX.set(x.get());
        })
        .onUpdate((e) => {
          x.set(Math.min(0, startX.get() + e.translationX));
        })
        .onEnd((e) => {
          if (x.get() + project(e.velocityX) < -THRESHOLD) {
            scheduleOnRN(haptic.commit);
            x.set(
              withTiming(-WIDTH, { duration: 200, easing: EASE_OUT }, (finished) => {
                if (finished) scheduleOnRN(onDelete, meal);
              }),
            );
          } else {
            x.set(withSpring(0, { duration: 300, dampingRatio: 1, velocity: e.velocityX }));
          }
        }),
    [x, startX, onDelete, meal],
  );

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // El rojo de debajo aparece a medida que se desliza: avisa qué va a pasar.
  const underStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, -THRESHOLD], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <Animated.View entering={ROW_IN} layout={ROW_CLOSE} style={styles.clip}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.under, underStyle]}>
        <Ionicons name="trash-outline" size={20} color={color.onAccent} />
        <Text style={styles.underText}>Borrar</Text>
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.row, rowStyle]}>
          <Pressable
            onLongPress={() => onAskDelete(meal)}
            accessibilityHint="Desliza a la izquierda o mantén presionado para borrar"
            accessibilityActions={[{ name: 'delete', label: 'Borrar' }]}
            onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onAskDelete(meal)}
            style={styles.content}
          >
            <View style={styles.main}>
              <Text style={styles.name} numberOfLines={1}>
                {meal.foodName}
              </Text>
              <Text style={styles.meta}>
                {meal.grams} g · {meal.proteinG} g prot.
              </Text>
            </View>
            <Text style={styles.kcal}>{Math.round(meal.kcal)}</Text>
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  under: {
    backgroundColor: color.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.xs,
    paddingRight: space.lg,
  },
  underText: { color: color.onAccent, fontSize: 13, fontWeight: '600' },
  row: {
    backgroundColor: color.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  content: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm + 2, gap: space.md },
  main: { flex: 1 },
  name: { color: color.text, fontSize: 15 },
  meta: { color: color.textMuted, fontSize: 13 },
  kcal: { color: color.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
