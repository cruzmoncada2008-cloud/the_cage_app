/**
 * Cómo se comporta un básico frente a su movimiento de competición. Solo coach.
 *
 * - "Variante de": de qué movimiento de competición cuelga.
 * - Ratio: 1RM de la variante / 1RM de competición. Con él, Progreso traduce el
 *   1RM estimado de la variante a su equivalente en competición.
 * - Curva de reps: 1 = la de competición. Una variante en la que cada rep
 *   cuesta más (pausa larga, tempo) lleva más de 1, y el 1RM estimado sale más
 *   alto con las mismas reps.
 *
 * El servidor lo guarda en el catálogo: si el ejercicio es del sistema, vale
 * para todos los atletas del gimnasio.
 */

import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { setExerciseVariant } from '@/api/endpoints';
import type { ExerciseCatalogOut } from '@/api/types';
import { color, palette, radius, space } from '@/theme/tokens';

/** "0,95" o "0.95" → 0.95. Vacío → null. NaN si no es un número. */
function parseNumber(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  return t === '' ? null : Number(t);
}

export function VariantSheet({
  exercise,
  catalog,
  onClose,
  onSaved,
}: {
  exercise: ExerciseCatalogOut;
  catalog: ExerciseCatalogOut[];
  onClose: () => void;
  onSaved: () => void;
}) {
  // Un solo nivel: solo cuelga de un básico que no es variante de nada.
  const candidates = catalog.filter(
    (e) => e.muscle === 'BASICOS' && e.variantOfId == null && e.id !== exercise.id,
  );
  const [variantOfId, setVariantOfId] = useState(exercise.variantOfId ?? null);
  const [ratio, setRatio] = useState(
    exercise.variantRatio == null ? '' : String(Math.round(exercise.variantRatio * 100)),
  );
  const [curve, setCurve] = useState(String(exercise.repCurve ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const pct = parseNumber(ratio);
    const repCurve = parseNumber(curve) ?? 1;
    if (pct !== null && !(pct >= 50 && pct <= 150)) {
      setError('El ratio va de 50 a 150 %.');
      return;
    }
    if (!(repCurve >= 0.5 && repCurve <= 2)) {
      setError('La curva va de 0.5 a 2.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await setExerciseVariant(exercise.id, {
        repCurve,
        variantOfId,
        variantRatio: variantOfId === null || pct === null ? null : pct / 100,
      });
      onSaved();
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.offline
            ? 'Sin conexión con el servidor.'
            : e.message
          : 'No se pudo guardar.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.lift} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar" />

        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <View style={styles.headText}>
              <Text style={styles.sheetTitle}>VARIANTE</Text>
              <Text style={styles.sub}>{exercise.name}</Text>
            </View>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
              <Ionicons name="close" size={19} color={color.textMuted} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Variante de</Text>
            <View style={styles.chips}>
              {[null, ...candidates].map((c) => {
                const id = c?.id ?? null;
                const on = variantOfId === id;
                return (
                  <Pressable
                    key={id ?? 'ninguna'}
                    onPress={() => setVariantOfId(id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, on && styles.chipOn]}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>
                      {c?.name ?? 'Ninguna (es de competición)'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {variantOfId !== null ? (
              <>
                <Text style={styles.fieldLabel}>
                  Ratio: % del 1RM de competición que se mueve en esta variante
                </Text>
                <TextInput
                  style={styles.input}
                  value={ratio}
                  onChangeText={setRatio}
                  keyboardType="decimal-pad"
                  placeholder="Ej. 92 (vacío = sin equivalente)"
                  placeholderTextColor={color.textFaint}
                  accessibilityLabel="Ratio frente a competición, en porcentaje"
                />
              </>
            ) : null}

            <Text style={styles.fieldLabel}>
              Curva de reps (1 = como competición; más de 1 = cada rep cuesta más)
            </Text>
            <TextInput
              style={styles.input}
              value={curve}
              onChangeText={setCurve}
              keyboardType="decimal-pad"
              placeholder="1"
              placeholderTextColor={color.textFaint}
              accessibilityLabel="Curva de reps"
            />

            {error !== null ? <Text style={styles.error}>{error}</Text> : null}
          </ScrollView>

          <View style={styles.sheetFooter}>
            <Pressable
              onPress={() => void save()}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.primary,
                busy && styles.off,
                pressed && !busy && styles.primaryPressed,
              ]}
            >
              {busy ? (
                <ActivityIndicator color={color.onAccent} />
              ) : (
                <Text style={styles.primaryText}>GUARDAR</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  lift: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)' },
  sheet: {
    maxHeight: '88%',
    backgroundColor: color.bgRaised,
    borderTopWidth: 1,
    borderTopColor: color.border,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    padding: space.lg,
    paddingBottom: space.sm,
  },
  headText: { flex: 1, gap: 2 },
  sheetTitle: { color: color.text, fontSize: 15, fontWeight: '600', letterSpacing: 2 },
  sub: { color: color.textMuted, fontSize: 12.5 },
  sheetBody: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm },
  sheetFooter: {
    flexDirection: 'row',
    padding: space.lg,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: color.border,
  },
  fieldLabel: { color: color.textFaint, fontSize: 12, letterSpacing: 0.2, marginTop: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  chipOn: { borderColor: color.accent, backgroundColor: color.rowHighlight },
  chipText: { color: color.textMuted, fontSize: 12 },
  chipTextOn: { color: color.text, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.chip,
  },
  error: { color: color.accent, fontSize: 12.5, lineHeight: 18, marginTop: space.sm },
  primary: {
    flex: 1,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
  },
  primaryPressed: { backgroundColor: palette.accentEdge },
  off: { opacity: 0.4 },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
});
