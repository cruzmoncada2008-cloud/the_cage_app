/**
 * Una fila de set, desde el lado del atleta.
 *
 * El atleta NO edita la prescripción: lee el objetivo que puso su coach y lo
 * marca como hecho. Si no le salió —se quedó corto de reps, cambió el peso—
 * abre el reporte de desviación desde el ⋮ y cuenta qué pasó. Ese reporte es lo
 * único que llega al motor, y solo cuando hubo diferencia.
 *
 * Se pinta como una fila de tabla: ⋮ · peso · reps · resultado · check. Las
 * columnas las fija la cabecera de SessionExerciseCard; si cambias un ancho
 * aquí, cámbialo allí.
 *
 * Un set pendiente también se registra deslizando: a la derecha es lo mismo
 * que el check, a la izquierda abre "no se hizo". El check sigue ahí: el
 * gesto es un atajo, nunca el único camino.
 *
 * Es el componente más caliente de la app: va memoizado y solo recibe
 * primitivos y callbacks estables.
 */

import { memo, useMemo, useRef } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  interpolate,
  Extrapolation,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Ionicons } from '@expo/vector-icons';
import { PressScale } from '@/components/PressScale';
import { SWAP_IN, haptic, project, rubberband } from '@/lib/motion';
import { color, palette, radius, space } from '@/theme/tokens';
import { Unit, formatNumber } from '@/lib/units';

interface Props {
  index: number;
  unit: Unit;
  /**
   * Lo que manda el plan. null cuando el ejercicio no tiene ningún peso
   * todavía: no hay objetivo que proponer, el atleta registra el suyo.
   */
  targetWeightKg: number | null;
  targetReps: number | null;
  why: string;
  /** Lo que el atleta reportó, si reportó algo distinto. */
  loggedWeightKg: number | null;
  loggedReps: string | null;
  /** Las partes tras la primera, en un set con técnica: "4+3". */
  loggedSubSets: string | null;
  /** El peso escrito como texto ("banda verde"): sale en lugar del número. */
  loggedLoadNote?: string | null;
  done: boolean;
  /** Es el próximo set pendiente de toda la sesión. */
  isNext: boolean;
  /** Solo cuando el ejercicio lleva back-off: distingue el top de los back-offs. */
  kind?: 'top' | 'backoff';
  /** Etiqueta de la técnica del set (RP, DROP, MYO). Gana a la de TOP/BACK. */
  techniqueTag?: string;
  /** Los pesos de las bajadas de un drop set, ya formateados: "→ 42,5 → 32,5". */
  chain?: string;
  /** Rango de reps de la semana ("8-12"). Se enseña cuando no hay reps objetivo. */
  repsHint?: string | null;
  /** Motivo si el set no se hizo: la fila lleva una X roja. */
  skipReason?: string | null;

  onToggle: () => void;
  onReport: () => void;
  /** Deslizar a la izquierda: abrir "no se hizo". */
  onSkip: () => void;
}

/** Anchos de las columnas fijas. La cabecera de la tabla usa los mismos. */
export const SET_COLUMNS = { menu: 34, result: 34, check: 48 } as const;

/** A partir de aquí (o con un golpe que llegaría hasta aquí) el deslizamiento cuenta. */
const THRESHOLD = 88;
/** Lo que sigue la fila al dedo antes de empezar a resistirse. */
const TRAVEL = 120;

export const SetRow = memo(function SetRow({
  index,
  unit,
  targetWeightKg,
  targetReps,
  why,
  loggedWeightKg,
  loggedReps,
  loggedSubSets,
  loggedLoadNote = null,
  done,
  isNext,
  kind,
  techniqueTag,
  chain,
  repsHint,
  skipReason,
  onToggle,
  onReport,
  onSkip,
}: Props) {
  const skipped = skipReason != null;
  const hasTarget = targetWeightKg !== null && targetReps !== null;
  const loggedRepsN = loggedReps == null ? null : parseInt(loggedReps, 10);
  const weightChanged =
    hasTarget &&
    done &&
    loggedLoadNote === null &&
    loggedWeightKg != null &&
    Math.abs(loggedWeightKg - targetWeightKg) > 0.01;
  const repsChanged = hasTarget && done && loggedRepsN != null && loggedRepsN !== targetReps;
  const deviated = weightChanged || repsChanged;

  const shownWeight = loggedWeightKg ?? targetWeightKg;
  const shownReps = loggedRepsN ?? targetReps;
  // Más tonelaje que el pautado cuenta como "por encima", aunque baje una de las dos.
  const above =
    deviated && (shownWeight ?? 0) * (shownReps ?? 0) > targetWeightKg * targetReps;
  // En la tabla, la explicación del set solo acompaña al que toca: en todas las
  // filas pendientes tapaba los números.
  const note = skipped
    ? `No se hizo: ${skipReason}`
    : done
      ? null
      : !hasTarget
        ? 'Registra tu peso con el check o deslizando.'
        : isNext
          ? why
          : null;

  // El check y el deslizamiento a la derecha hacen lo mismo.
  const commit = hasTarget && !skipped ? onToggle : onReport;

  // Los callbacks llegan nuevos en cada render de la tarjeta. Si el gesto
  // dependiera de ellos se reconstruiría a mitad de un arrastre y lo soltaría;
  // así el gesto es estable y siempre llama al último.
  const actions = useRef({ commit, onSkip });
  actions.current = { commit, onSkip };
  const fire = useMemo(
    () => (dir: number) => (dir > 0 ? actions.current.commit() : actions.current.onSkip()),
    [],
  );

  const x = useSharedValue(0);
  const startX = useSharedValue(0);
  const canSwipe = !done && !skipped;

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(canSwipe)
        // Declarar el eje: sin esto el gesto le roba el scroll vertical a la lista.
        .activeOffsetX([-12, 12])
        .failOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(x);
          startX.set(x.get());
        })
        .onUpdate((e) => {
          const next = startX.get() + e.translationX;
          const over = Math.abs(next) - TRAVEL;
          x.set(over <= 0 ? next : Math.sign(next) * (TRAVEL + rubberband(over, TRAVEL)));
        })
        .onEnd((e) => {
          // Decide la velocidad, no solo la distancia: un golpe corto basta.
          const projected = x.get() + project(e.velocityX);
          const dir = projected > THRESHOLD ? 1 : projected < -THRESHOLD ? -1 : 0;
          x.set(withSpring(0, { duration: 300, dampingRatio: dir === 0 ? 1 : 0.8, velocity: e.velocityX }));
          if (dir !== 0) scheduleOnRN(fire, dir);
        }),
    [canSwipe, x, startX, fire],
  );

  // Un toque al cruzar el umbral, en los dos sentidos: se nota cuándo soltar.
  useAnimatedReaction(
    () => (x.get() > THRESHOLD ? 1 : x.get() < -THRESHOLD ? -1 : 0),
    (cur, prev) => {
      if (prev !== null && cur !== prev && cur !== 0) scheduleOnRN(haptic.step);
    },
  );

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const doneReveal = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, THRESHOLD], [0, 1], Extrapolation.CLAMP),
  }));
  const skipReveal = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-THRESHOLD, 0], [1, 0], Extrapolation.CLAMP),
  }));
  const doneIcon = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(x.get(), [THRESHOLD * 0.5, THRESHOLD], [0.85, 1], Extrapolation.CLAMP) }],
  }));
  const skipIcon = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(x.get(), [-THRESHOLD, -THRESHOLD * 0.5], [1, 0.85], Extrapolation.CLAMP) }],
  }));

  const state = skipped ? 'skip' : done ? 'done' : 'pending';

  return (
    <View style={styles.row}>
      {canSwipe ? (
        <>
          <Animated.View pointerEvents="none" style={[styles.action, styles.actionDone, doneReveal]}>
            <Animated.View style={[styles.actionInner, doneIcon]}>
              <Ionicons name="checkmark" size={20} color={color.onDone} />
              <Text style={styles.actionDoneText}>{hasTarget ? 'Hecho' : 'Registrar'}</Text>
            </Animated.View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.action, styles.actionSkip, skipReveal]}>
            <Animated.View style={[styles.actionInner, skipIcon]}>
              <Text style={styles.actionSkipText}>No se hizo</Text>
              <Ionicons name="close" size={20} color={color.onAccent} />
            </Animated.View>
          </Animated.View>
        </>
      ) : null}

      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.surface, isNext && styles.surfaceNext, slide]}>
          <View style={styles.cols}>
            <Pressable
              onPress={onReport}
              accessibilityRole="button"
              accessibilityLabel={
                done ? `Corregir el set ${index + 1}` : `No pude con el set ${index + 1}`
              }
              hitSlop={{ top: 8, bottom: 8, left: 8 }}
              style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
            >
              <Ionicons name="ellipsis-vertical" size={16} color={color.textFaint} />
            </Pressable>

            <View style={styles.cell}>
              {techniqueTag !== undefined ? (
                <Text style={[styles.kind, styles.kindTech]}>{techniqueTag}</Text>
              ) : kind !== undefined ? (
                <Text style={styles.kind}>{kind === 'top' ? 'TOP' : 'BACK'}</Text>
              ) : null}
              {done && loggedLoadNote !== null ? (
                <Text style={[styles.loadNote, styles.valueDone]} numberOfLines={2}>
                  {loggedLoadNote}
                </Text>
              ) : (
                <Text style={[styles.value, (done || skipped) && styles.valueDone, weightChanged && styles.valueChanged]}>
                  {skipped || shownWeight === null ? '—' : formatNumber(shownWeight, unit)}
                </Text>
              )}
              {weightChanged ? (
                <Text style={styles.was}>{formatNumber(targetWeightKg, unit)}</Text>
              ) : null}
              {chain !== undefined ? <Text style={styles.chain}>{chain}</Text> : null}
            </View>

            <View style={styles.cell}>
              <Text style={[styles.value, (done || skipped) && styles.valueDone, repsChanged && styles.valueChanged]}>
                {skipped ? '—' : (shownReps ?? repsHint ?? '—')}
                {done && loggedSubSets ? (
                  <Text style={styles.subSets}>+{loggedSubSets}</Text>
                ) : null}
              </Text>
              {repsChanged ? <Text style={styles.was}>{targetReps}</Text> : null}
            </View>

            <View
              style={styles.result}
              accessible={done}
              accessibilityLabel={
                deviated ? 'Reportado, el motor lo tendrá en cuenta' : 'Objetivo cumplido'
              }
            >
              {done && hasTarget ? (
                <Ionicons
                  name={deviated ? (above ? 'trending-up' : 'trending-down') : 'radio-button-on-outline'}
                  size={deviated ? 18 : 19}
                  color={deviated ? (above ? palette.a300 : color.accent) : color.textFaint}
                />
              ) : null}
            </View>

            <PressScale
              onPress={commit}
              accessibilityRole="checkbox"
              accessibilityLabel={
                skipped
                  ? `Set ${index + 1} no se hizo: ${skipReason}`
                  : hasTarget
                    ? done
                      ? `Desmarcar set ${index + 1}`
                      : `Marcar set ${index + 1} como hecho`
                    : `Registrar el set ${index + 1}`
              }
              accessibilityState={{ checked: done }}
              hitSlop={8}
              style={[
                styles.check,
                skipped
                  ? styles.checkSkipped
                  : done
                    ? styles.checkDone
                    : isNext
                      ? styles.checkNext
                      : styles.checkPending,
              ]}
            >
              {/* Con la clave cambia de icono montándose de nuevo: el ✓ o la X
                  entran con un pop corto. Al abrir la sesión no se anima nada
                  (LayoutAnimationConfig en la pantalla). */}
              <Animated.View key={state} entering={state === 'pending' ? undefined : SWAP_IN}>
                <Ionicons
                  name={skipped ? 'close' : done ? 'checkmark' : 'ellipse-outline'}
                  size={skipped ? 22 : done ? 19 : 15}
                  color={skipped ? color.accent : done ? color.onDone : color.textFaint}
                />
              </Animated.View>
            </PressScale>
          </View>

          {note ? (
            <Text style={[styles.why, skipped && styles.whySkipped]} numberOfLines={2}>
              {note}
            </Text>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
    overflow: 'hidden',
  },
  // Lo que se desliza: opaco, para tapar las acciones que hay debajo.
  surface: {
    minHeight: 60,
    justifyContent: 'center',
    paddingVertical: space.xs,
    paddingLeft: space.xs,
    paddingRight: space.md,
    backgroundColor: color.bg,
  },
  surfaceNext: { backgroundColor: color.rowNextSolid },
  action: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
  },
  actionDone: { backgroundColor: color.done, justifyContent: 'flex-start' },
  actionSkip: { backgroundColor: color.accent, justifyContent: 'flex-end' },
  actionInner: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  actionDoneText: { color: color.onDone, fontSize: 14, fontWeight: '600' },
  actionSkipText: { color: color.onAccent, fontSize: 14, fontWeight: '600' },
  cols: { flexDirection: 'row', alignItems: 'center' },
  menu: {
    width: SET_COLUMNS.menu,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cell: { flex: 1, alignItems: 'center' },
  kind: { color: color.accent, fontSize: 10, fontWeight: '500', letterSpacing: 1.6 },
  kindTech: { color: color.tech, fontWeight: '600' },
  chain: { color: color.textMuted, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  subSets: { color: palette.a300, fontSize: 15 },
  value: {
    color: color.text,
    fontSize: 18,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  valueDone: { color: color.textMuted },
  loadNote: { color: color.text, fontSize: 13, fontWeight: '500' },
  valueChanged: { color: palette.a300 },
  was: {
    color: color.textFaint,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
    textDecorationLine: 'line-through',
  },
  result: { width: SET_COLUMNS.result, alignItems: 'center' },
  check: {
    width: SET_COLUMNS.check,
    height: SET_COLUMNS.check,
    borderRadius: radius.chip,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    // El cambio de color al marcar acompaña al pop del icono. Incluye
    // `transform` para no pisar la transición de PressScale.
    transitionProperty: ['transform', 'backgroundColor', 'borderColor'],
    transitionDuration: '150ms',
    transitionTimingFunction: 'ease-out', // Reanimated CSS: solo nombres predefinidos o cubicBezier(); el texto 'cubic-bezier(...)' revienta la pantalla.
  },
  checkDone: { backgroundColor: color.done, borderColor: color.done },
  checkPending: { backgroundColor: 'transparent', borderColor: color.border },
  checkNext: { backgroundColor: 'transparent', borderColor: color.accent },
  checkSkipped: { backgroundColor: color.rowHighlight, borderColor: color.accent },
  pressed: { opacity: 0.6 },
  why: {
    color: color.textMuted,
    fontSize: 12,
    marginLeft: SET_COLUMNS.menu,
    paddingBottom: space.sm,
  },
  whySkipped: { color: color.accent },
});
