/**
 * Reporte de desviación: "esto es lo que pautó tu coach, esto es lo que hice".
 *
 * Es la única entrada numérica que tiene el atleta, y solo se abre cuando algo
 * no salió como estaba escrito. Por eso el formulario parte relleno con el
 * objetivo: si el atleta solo bajó una repetición, toca un botón y guarda.
 *
 * Desde aquí también se marca que el set —o lo que queda del ejercicio— no se
 * hizo. El motivo es obligatorio: un hueco sin explicación no le dice nada al
 * coach.
 *
 * La hoja se cierra arrastrándola hacia abajo, y basta un golpe corto: decide
 * la velocidad, no solo la distancia. Lo que se guarda se aplica al instante
 * (el set se marca y el descanso arranca) mientras la hoja baja.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PressScale } from '@/components/PressScale';
import { EASE_OUT, EASE_SHEET, SWAP_IN, haptic, project, rubberband } from '@/lib/motion';
import { Ionicons } from '@expo/vector-icons';
import { color, palette, radius, space } from '@/theme/tokens';
import { Unit, formatNumber, parseWeightInput } from '@/lib/units';

export interface DeviationTarget {
  exerciseId: string;
  exerciseName: string;
  index: number;
  /** null cuando el ejercicio no tiene ningún peso pautado todavía. */
  targetWeightKg: number | null;
  targetReps: number | null;
  loggedWeightKg: number | null;
  /** El peso escrito como texto ("banda verde"), si lo hay. */
  loggedLoadNote?: string | null;
  loggedReps: string | null;
  /** Básico: se ofrece apuntar el RIR/RPE del set. */
  isBasic?: boolean;
  /** RPE ya apuntado ("8.5"), si lo hay. */
  loggedRpe?: string | null;
  /** Motivo si el set ya está marcado como no hecho. */
  skipReason: string | null;
  /** Abrir directamente en "no se hizo". */
  startSkip?: boolean;
}

/**
 * Esfuerzo del set. Se guarda SIEMPRE como RPE (el campo que ya viaja al
 * servidor): RIR n = RPE 10 − n. El atleta elige en qué escala piensa, porque
 * su hoja usa las dos según la fase.
 */
const RIR_VALUES = [0, 1, 2, 3, 4, 5];
const RPE_VALUES = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
/** La escala elegida se recuerda mientras la app está abierta. */
let lastScale: 'RIR' | 'RPE' = 'RIR';

/** Atajos: rellenan el motivo, que se puede seguir editando. */
const REASONS = ['Dolor o molestia', 'Sin tiempo', 'Máquina ocupada', 'Fatiga'];

interface Props {
  target: DeviationTarget | null;
  unit: Unit;
  /**
   * `rpe` es null si no lo apuntó: es opcional. Con el peso escrito como texto
   * ("banda verde"), `weightKg` es null y el texto va en `loadNote`.
   */
  onSave: (weightKg: number | null, reps: number, rpe: string | null, loadNote: string | null) => void;
  /** No se hizo: el motivo y si vale para todo lo que queda del ejercicio. */
  onSkip: (reason: string, wholeExercise: boolean) => void;
  /** Quita el "no se hizo": el set vuelve a pendiente. */
  onUnskip: () => void;
  /** Se llama cuando la hoja ya terminó de bajar: ahí se desmonta. */
  onClose: () => void;
}

// Fuera del componente: un builder dentro del render se reconstruye cada vez.

export function DeviationSheet({ target, unit, onSave, onSkip, onUnskip, onClose }: Props) {
  const [weightText, setWeightText] = useState('');
  /** El peso se escribe con letras: "banda verde" en unas dominadas asistidas. */
  const [asText, setAsText] = useState(false);
  const [reps, setReps] = useState(0);
  const [error, setError] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [reason, setReason] = useState('');
  const [whole, setWhole] = useState(false);
  const [rpe, setRpe] = useState<number | null>(null);
  const [scale, setScale] = useState<'RIR' | 'RPE'>(lastScale);
  // ── La hoja: posición, altura medida y arrastre ────────────────────────────
  // Cerrada = fuera de pantalla. `y` es lo único que mueve la hoja y el fondo:
  // con una animación de entrada aparte, las dos se peleaban al reabrir (el
  // fondo parpadeaba y la hoja se quedaba abajo hasta saltar de golpe).
  const y = useSharedValue(Dimensions.get('window').height);
  const startY = useSharedValue(0);
  const height = useSharedValue(600);
  const shakeX = useSharedValue(0);

  /** Aplica `then` ya (mismo instante que la vibración) y baja la hoja. */
  const dismiss = useCallback(
    (then?: () => void) => {
      then?.();
      // La salida, algo más rápida que la entrada: el atleta ya terminó aquí.
      y.set(
        withTiming(height.get(), { duration: 220, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        }),
      );
    },
    [y, height, onClose],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(y);
          startY.set(y.get());
        })
        .onUpdate((e) => {
          const next = startY.get() + e.translationY;
          // Hacia abajo sigue al dedo; hacia arriba se resiste.
          y.set(next >= 0 ? next : rubberband(next, height.get()));
        })
        .onEnd((e) => {
          if (y.get() + project(e.velocityY) > height.get() * 0.4) {
            y.set(
              withSpring(
                height.get(),
                { duration: 300, dampingRatio: 1, velocity: e.velocityY, overshootClamping: true },
                (finished) => {
                  if (finished) scheduleOnRN(onClose);
                },
              ),
            );
          } else {
            y.set(withSpring(0, { duration: 300, dampingRatio: 0.8, velocity: e.velocityY }));
            scheduleOnRN(haptic.commit);
          }
        }),
    [y, startY, height, onClose],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  // El fondo sale del mismo valor: siempre en sincronía con la hoja.
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP),
  }));
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.get() }] }));

  function shake() {
    haptic.error();
    shakeX.set(
      withSequence(
        ...[10, -9, 7, -5, 3, 0].map((v) => withTiming(v, { duration: 45, easing: EASE_OUT })),
      ),
    );
  }

  function stepReps(delta: number) {
    setReps((r) => Math.min(100, Math.max(0, r + delta)));
    haptic.step();
  }

  // Se rellena al ABRIR (otro set u otro modo), no en cada render del padre:
  // el objeto `target` es nuevo en cada render de la pantalla y, atado a él,
  // borraba lo que el atleta iba tecleando cada vez que cambiaba la cola de sync.
  const openKey = target === null ? null : `${target.exerciseId}:${target.index}:${target.startSkip ? 1 : 0}`;

  useEffect(() => {
    if (!target) return;
    const startKg = target.loggedWeightKg ?? target.targetWeightKg;
    const startReps = parseInt(target.loggedReps ?? '', 10);
    const note = target.loggedLoadNote ?? null;
    setAsText(note !== null);
    setWeightText(note ?? (startKg === null ? '' : formatNumber(startKg, unit)));
    setReps(Number.isFinite(startReps) ? startReps : (target.targetReps ?? 0));
    setError(false);
    setSkipping(target.skipReason !== null || target.startSkip === true);
    setReason(target.skipReason ?? '');
    setWhole(false);
    const logged = Number.parseFloat(target.loggedRpe ?? '');
    setRpe(Number.isFinite(logged) ? logged : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey, unit]);

  // Antes de pintar, no en useEffect: si el hilo de JS va cargado, el efecto
  // llega tarde y la hoja se queda escondida un instante.
  useLayoutEffect(() => {
    if (openKey !== null) y.set(withTiming(0, { duration: 300, easing: EASE_SHEET }));
  }, [openKey, y]);

  function saveSkip() {
    const r = reason.trim();
    if (!r) {
      setError(true);
      shake();
      return;
    }
    dismiss(() => onSkip(r, whole));
  }

  function save() {
    if (!target) return;
    const note = weightText.trim();
    const kg = asText ? null : parseWeightInput(weightText, unit);
    if ((asText ? note === '' : kg == null) || reps < 1) {
      setError(true);
      shake();
      return;
    }
    const effort = target.isBasic && rpe !== null ? String(rpe) : null;
    dismiss(() => onSave(kg, reps, effort, asText ? note.slice(0, 60) : null));
  }

  return (
    <Modal visible={target != null} transparent animationType="none" onRequestClose={() => dismiss()}>
      {/* En Android un Modal es otra ventana: los gestos necesitan su propia raíz. */}
      <GestureHandlerRootView style={styles.lift}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}
      />
      {/* Sube con el teclado: sin esto, en Android tapa el campo que se escribe. */}
      <KeyboardAvoidingView style={styles.lift} behavior="padding">
        <Pressable style={styles.lift} onPress={() => dismiss()} accessibilityLabel="Cerrar" />

        <GestureDetector gesture={pan}>
        <Animated.View
          onLayout={(e) => height.set(e.nativeEvent.layout.height)}
          style={[styles.sheet, sheetStyle]}
        >
          <View style={styles.grabber} />

          {skipping ? (
            <>
              <View style={styles.body}>
                <Text style={styles.title}>¿Por qué no se hizo?</Text>
                <Text style={styles.subject}>
                  {target?.exerciseName} · set {(target?.index ?? 0) + 1}
                </Text>

                <View style={styles.chips}>
                  {REASONS.map((r) => (
                    <Pressable
                      key={r}
                      onPress={() => {
                        setReason(r);
                        setError(false);
                      }}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.chip,
                        reason === r && styles.chipOn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.chipText, reason === r && styles.chipTextOn]}>{r}</Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.fieldLabel}>Motivo</Text>
                <Animated.View style={shakeStyle}>
                <TextInput
                  value={reason}
                  onChangeText={(t) => {
                    setReason(t);
                    setError(false);
                  }}
                  placeholder="Escribe qué pasó"
                  placeholderTextColor={color.textFaint}
                  maxLength={200}
                  multiline
                  accessibilityLabel="Motivo por el que no se hizo"
                  style={[styles.input, styles.reason, error && styles.inputError]}
                />
                </Animated.View>
                {error ? <Text style={styles.error}>El motivo es obligatorio.</Text> : null}

                <View style={styles.scope}>
                  {[false, true].map((w) => (
                    <Pressable
                      key={String(w)}
                      onPress={() => setWhole(w)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: whole === w }}
                      style={({ pressed }) => [
                        styles.chip,
                        styles.scopeItem,
                        whole === w && styles.chipOn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.chipText, whole === w && styles.chipTextOn]}>
                        {w ? 'Todo el ejercicio' : 'Solo este set'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.actions}>
                <Pressable
                  onPress={() => {
                    if (target?.skipReason != null) dismiss(onUnskip);
                    else if (target?.startSkip) dismiss();
                    else setSkipping(false);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryText}>
                    {target?.skipReason != null ? 'Quitar la X' : 'Volver'}
                  </Text>
                </Pressable>
                <PressScale
                  onPress={saveSkip}
                  accessibilityRole="button"
                  containerStyle={styles.grow}
                  style={styles.primary}
                >
                  <Text style={styles.primaryText}>Guardar</Text>
                </PressScale>
              </View>
            </>
          ) : (
          <>
          <View style={styles.body}>
            <Text style={styles.title}>¿Qué pasó?</Text>
            <Text style={styles.subject}>
              {target?.exerciseName} · set {(target?.index ?? 0) + 1}
            </Text>

            <View style={styles.prescribed}>
              <Text style={styles.prescribedLabel}>Tu coach pautó</Text>
              <Text style={styles.prescribedValue}>
                {target === null
                  ? ''
                  : target.targetWeightKg === null
                    ? 'Sin carga pautada — registra lo que usaste'
                    : `${formatNumber(target.targetWeightKg, unit)} ${unit} × ${target.targetReps}`}
              </Text>
            </View>

            <Text style={styles.fieldLabel}>Repeticiones que conseguiste</Text>
            <View style={styles.stepper}>
              <Pressable
                onPress={() => stepReps(-1)}
                accessibilityRole="button"
                accessibilityLabel="Una repetición menos"
                style={({ pressed }) => [styles.step, pressed && styles.pressed]}
              >
                <Text style={styles.stepText}>−</Text>
              </Pressable>
              <View style={styles.repsBox}>
                <Animated.Text key={reps} entering={SWAP_IN} style={styles.reps}>
                  {reps}
                </Animated.Text>
              </View>
              <Pressable
                onPress={() => stepReps(1)}
                accessibilityRole="button"
                accessibilityLabel="Una repetición más"
                style={({ pressed }) => [styles.step, pressed && styles.pressed]}
              >
                <Text style={styles.stepText}>+</Text>
              </Pressable>
            </View>

            <View style={styles.weightHead}>
              <Text style={styles.fieldLabel}>
                {asText ? 'Carga que usaste (texto)' : `Peso que usaste (${unit})`}
              </Text>
              {/* Dominadas o fondos con banda: lo que se apunta es la banda. */}
              <Pressable
                onPress={() => {
                  setAsText((v) => !v);
                  setWeightText('');
                  setError(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={asText ? 'Escribir un peso' : 'Escribir texto en vez de peso'}
                hitSlop={8}
                style={[styles.scaleItem, asText && styles.chipOn]}
              >
                <Text style={[styles.chipText, asText && styles.chipTextOn]}>
                  {asText ? '123' : 'Abc'}
                </Text>
              </Pressable>
            </View>
            <Animated.View style={shakeStyle}>
            <TextInput
              // La clave cambia el teclado al alternar: sin remontar, Android
              // se queda con el teclado anterior.
              key={asText ? 'texto' : 'peso'}
              value={weightText}
              onChangeText={(t) => {
                setWeightText(t);
                setError(false);
              }}
              keyboardType={asText ? 'default' : 'decimal-pad'}
              inputMode={asText ? 'text' : 'decimal'}
              maxLength={asText ? 60 : undefined}
              placeholder={asText ? 'Banda verde, lastre 10 kg…' : undefined}
              placeholderTextColor={color.textFaint}
              returnKeyType="done"
              accessibilityLabel={asText ? 'Carga usada, en texto' : `Peso usado en ${unit}`}
              style={[styles.input, error && styles.inputError]}
            />
            </Animated.View>
            {error ? (
              <Text style={styles.error}>
                {asText
                  ? 'Escribe la carga y al menos una repetición.'
                  : 'Escribe un peso válido y al menos una repetición.'}
              </Text>
            ) : null}

            {target?.isBasic ? (
              <>
                <View style={styles.effortHead}>
                  <Text style={styles.fieldLabel}>Esfuerzo (opcional)</Text>
                  <View style={styles.scaleToggle}>
                    {(['RIR', 'RPE'] as const).map((s) => (
                      <Pressable
                        key={s}
                        onPress={() => {
                          setScale(s);
                          lastScale = s;
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: scale === s }}
                        style={[styles.scaleItem, scale === s && styles.chipOn]}
                      >
                        <Text style={[styles.chipText, scale === s && styles.chipTextOn]}>
                          {s}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                <View style={styles.chips}>
                  {(scale === 'RIR' ? RIR_VALUES : RPE_VALUES).map((v) => {
                    const asRpe = scale === 'RIR' ? 10 - v : v;
                    const on = rpe === asRpe;
                    return (
                      <Pressable
                        key={v}
                        // Tocar el elegido lo quita: el campo es opcional.
                        onPress={() => {
                          setRpe(on ? null : asRpe);
                          haptic.step();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${scale} ${v}`}
                        accessibilityState={{ selected: on }}
                        style={({ pressed }) => [
                          styles.chip,
                          styles.effortChip,
                          on && styles.chipOn,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{v}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {rpe !== null ? (
                  <Text style={styles.effortNote}>
                    {scale === 'RIR' ? `= RPE ${rpe}` : `= RIR ${10 - rpe}`}
                  </Text>
                ) : null}
              </>
            ) : null}

            <Pressable
              onPress={() => {
                setSkipping(true);
                setError(false);
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.skipLink, pressed && styles.pressed]}
            >
              <Ionicons name="close-circle-outline" size={17} color={color.accent} />
              <Text style={styles.skipLinkText}>No se hizo este set</Text>
            </Pressable>
          </View>

          <View style={styles.actions}>
            <Pressable
              onPress={() => dismiss()}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryText}>
                {target?.targetWeightKg === null ? 'Cancelar' : 'Lo hice tal cual'}
              </Text>
            </Pressable>
            <PressScale
              onPress={save}
              accessibilityRole="button"
              containerStyle={styles.grow}
              style={styles.primary}
            >
              <Text style={styles.primaryText}>Guardar</Text>
            </PressScale>
          </View>
          </>
          )}
        </Animated.View>
        </GestureDetector>
      </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lift: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(10,10,10,0.72)' },
  repsBox: { flex: 1, alignItems: 'center' },
  sheet: {
    backgroundColor: color.bgRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    borderColor: color.border,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.border,
    alignSelf: 'center',
    marginTop: space.md,
  },
  body: { padding: space.lg, gap: space.sm },
  title: { color: color.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  subject: { color: color.textMuted, fontSize: 13, marginTop: -6 },
  prescribed: {
    marginTop: space.sm,
    padding: space.md,
    borderRadius: radius.chip,
    backgroundColor: color.bgSunken,
    borderLeftWidth: 3,
    borderLeftColor: color.accent,
    gap: 3,
  },
  prescribedLabel: { color: color.textFaint, fontSize: 12, letterSpacing: 0.2 },
  prescribedValue: {
    color: color.text,
    fontSize: 17,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  fieldLabel: { color: palette.n400, fontSize: 12, marginTop: space.md },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  step: {
    width: 52,
    height: 52,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { color: color.text, fontSize: 22 },
  reps: {
    textAlign: 'center',
    color: color.text,
    fontSize: 30,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  input: {
    color: color.text,
    fontSize: 18,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    paddingVertical: space.md,
    paddingHorizontal: space.md,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.chip,
  },
  inputError: { borderColor: color.accent },
  error: { color: color.accent, fontSize: 12 },
  actions: {
    flexDirection: 'row',
    gap: space.md,
    padding: space.lg,
    paddingTop: space.md,
    paddingBottom: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  secondary: {
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  secondaryText: { color: color.textMuted, fontSize: 14, fontWeight: '500' },
  grow: { flex: 1 },
  primary: {
    paddingVertical: space.md,
    borderRadius: radius.chip,
    backgroundColor: color.accent,
    alignItems: 'center',
  },
  primaryText: { color: color.onAccent, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  skipLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    alignSelf: 'flex-start',
    minHeight: 44,
    marginTop: space.xs,
  },
  skipLinkText: { color: color.accent, fontSize: 14, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm },
  chip: {
    minHeight: 36,
    paddingHorizontal: space.md,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.chip,
  },
  chipOn: { borderColor: color.accent, backgroundColor: color.rowHighlight },
  chipText: { color: color.textMuted, fontSize: 13 },
  chipTextOn: { color: color.text, fontWeight: '600' },
  effortHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  weightHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  scaleToggle: { flexDirection: 'row', gap: space.xs },
  scaleItem: {
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.chip,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  effortChip: { minWidth: 40, alignItems: 'center' },
  effortNote: { color: color.textFaint, fontSize: 11.5, marginTop: space.xs },
  reason: { fontSize: 15, fontWeight: '400', minHeight: 72, textAlignVertical: 'top' },
  scope: { flexDirection: 'row', gap: space.xs, marginTop: space.md },
  scopeItem: { flex: 1, alignItems: 'center' },
});
