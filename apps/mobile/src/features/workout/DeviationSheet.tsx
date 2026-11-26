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
 */

import { useEffect, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { usePop, usePressScale, useShake } from '@/lib/motion';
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
  loggedReps: string | null;
  /** Motivo si el set ya está marcado como no hecho. */
  skipReason: string | null;
  /** Abrir directamente en "no se hizo". */
  startSkip?: boolean;
}

/** Atajos: rellenan el motivo, que se puede seguir editando. */
const REASONS = ['Dolor o molestia', 'Sin tiempo', 'Máquina ocupada', 'Fatiga'];

interface Props {
  target: DeviationTarget | null;
  unit: Unit;
  onSave: (weightKg: number, reps: number) => void;
  /** No se hizo: el motivo y si vale para todo lo que queda del ejercicio. */
  onSkip: (reason: string, wholeExercise: boolean) => void;
  /** Quita el "no se hizo": el set vuelve a pendiente. */
  onUnskip: () => void;
  /** Vuelve a dejar el set exactamente como lo pautó el coach. */
  onReset: () => void;
  onClose: () => void;
}

export function DeviationSheet({ target, unit, onSave, onSkip, onUnskip, onReset, onClose }: Props) {
  const [weightText, setWeightText] = useState('');
  const [reps, setReps] = useState(0);
  const [error, setError] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [reason, setReason] = useState('');
  const [whole, setWhole] = useState(false);
  const repsPop = usePop(reps, 1.25);
  const [shakeX, shake] = useShake();
  const press = usePressScale(0.95);

  useEffect(() => {
    if (!target) return;
    const startKg = target.loggedWeightKg ?? target.targetWeightKg;
    const startReps = parseInt(target.loggedReps ?? '', 10);
    setWeightText(startKg === null ? '' : formatNumber(startKg, unit));
    setReps(Number.isFinite(startReps) ? startReps : (target.targetReps ?? 0));
    setError(false);
    setSkipping(target.skipReason !== null || target.startSkip === true);
    setReason(target.skipReason ?? '');
    setWhole(false);
  }, [target, unit]);

  function saveSkip() {
    const r = reason.trim();
    if (!r) {
      setError(true);
      shake();
      return;
    }
    onSkip(r, whole);
  }

  function save() {
    if (!target) return;
    const kg = parseWeightInput(weightText, unit);
    if (kg == null || reps < 1) {
      setError(true);
      shake();
      return;
    }
    onSave(kg, reps);
  }

  return (
    <Modal visible={target != null} transparent animationType="slide" onRequestClose={onClose}>
      {/* Sube con el teclado: sin esto, en Android tapa el campo que se escribe. */}
      <KeyboardAvoidingView style={styles.lift} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar" />

        <View style={styles.sheet}>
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
                <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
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
                    if (target?.skipReason != null) onUnskip();
                    else if (target?.startSkip) onClose();
                    else setSkipping(false);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
                >
                  <Text style={styles.secondaryText}>
                    {target?.skipReason != null ? 'Quitar la X' : 'Volver'}
                  </Text>
                </Pressable>
                <Animated.View style={[styles.grow, { transform: [{ scale: press.scale }] }]}>
                  <Pressable
                    onPress={saveSkip}
                    onPressIn={press.onPressIn}
                    onPressOut={press.onPressOut}
                    accessibilityRole="button"
                    style={styles.primary}
                  >
                    <Text style={styles.primaryText}>Guardar</Text>
                  </Pressable>
                </Animated.View>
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
                onPress={() => setReps((r) => Math.max(0, r - 1))}
                accessibilityRole="button"
                accessibilityLabel="Una repetición menos"
                style={({ pressed }) => [styles.step, pressed && styles.pressed]}
              >
                <Text style={styles.stepText}>−</Text>
              </Pressable>
              <Animated.Text style={[styles.reps, { transform: [{ scale: repsPop }] }]}>
                {reps}
              </Animated.Text>
              <Pressable
                onPress={() => setReps((r) => Math.min(100, r + 1))}
                accessibilityRole="button"
                accessibilityLabel="Una repetición más"
                style={({ pressed }) => [styles.step, pressed && styles.pressed]}
              >
                <Text style={styles.stepText}>+</Text>
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>Peso que usaste ({unit})</Text>
            <Animated.View style={{ transform: [{ translateX: shakeX }] }}>
            <TextInput
              value={weightText}
              onChangeText={(t) => {
                setWeightText(t);
                setError(false);
              }}
              keyboardType="decimal-pad"
              inputMode="decimal"
              returnKeyType="done"
              accessibilityLabel={`Peso usado en ${unit}`}
              style={[styles.input, error && styles.inputError]}
            />
            </Animated.View>
            {error ? (
              <Text style={styles.error}>
                Escribe un peso válido y al menos una repetición.
              </Text>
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
              onPress={onReset}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryText}>
                {target?.targetWeightKg === null ? 'Cancelar' : 'Lo hice tal cual'}
              </Text>
            </Pressable>
            <Animated.View style={[styles.grow, { transform: [{ scale: press.scale }] }]}>
              <Pressable
                onPress={save}
                onPressIn={press.onPressIn}
                onPressOut={press.onPressOut}
                accessibilityRole="button"
                style={styles.primary}
              >
                <Text style={styles.primaryText}>Guardar</Text>
              </Pressable>
            </Animated.View>
          </View>
          </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lift: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(10,10,10,0.72)' },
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
    flex: 1,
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
  reason: { fontSize: 15, fontWeight: '400', minHeight: 72, textAlignVertical: 'top' },
  scope: { flexDirection: 'row', gap: space.xs, marginTop: space.md },
  scopeItem: { flex: 1, alignItems: 'center' },
});
