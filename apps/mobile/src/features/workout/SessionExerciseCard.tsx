/**
 * Un ejercicio de la sesión del servidor.
 *
 * A diferencia de la tarjeta anterior, esta NO calcula nada: el plan viene
 * resuelto del servidor, con su carga, sus series y la explicación de por qué.
 * Lo único que pasa aquí es pintar y recoger lo que el atleta marca.
 *
 * Que el cálculo esté en un solo sitio importa: mientras el móvil resolvía su
 * propio plan, había dos implementaciones que podían discrepar. Ahora el móvil
 * muestra lo que se persistió, que es lo que el coach ve y lo que alimentará
 * la semana que viene.
 */

import { type ReactNode, memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';

import type { SessionExerciseOut } from '@/api/types';
import { SET_COLUMNS, SetRow } from './SetRow';
import { TechniquePanel } from './TechniquePanel';
import { muscleLabel } from '@/lib/muscles';
import { formatRest, repsLabel } from '@/lib/prescription';
import { type TechniquePlan, dropWeights, techniqueOf, techniqueTag } from '@/lib/technique';
import { type Unit, formatNumber } from '@/lib/units';
import { color, palette, radius, space, type } from '@/theme/tokens';

interface ResolvedSet {
  index: number;
  targetWeightKg: number | null;
  targetReps: number | null;
  /** Rango de esta serie si el coach pautó reps por serie. */
  repLo?: number | null;
  repHi?: number | null;
  why: string;
  loggedWeightKg: number | null;
  loggedReps: string | null;
  loggedSubSets: string | null;
  loggedLoadNote: string | null;
  done: boolean;
  backoff: boolean;
  skipReason: string | null;
}

interface Props {
  exercise: SessionExerciseOut;
  sets: ResolvedSet[];
  unit: Unit;
  /** Descanso entre series: el del plan o el que eligió el atleta en Ajustes. */
  restSeconds: number;
  /** Lo que va antes de la tabla: la pregunta de agujetas al empezar un músculo. */
  prelude?: ReactNode;
  /** Índice del próximo set pendiente en este ejercicio, o null. */
  nextPendingIndex: number | null;
  onToggle: (index: number) => void;
  onReport: (index: number) => void;
  /** Deslizar un set a la izquierda: "no se hizo". */
  onSkip: (index: number) => void;
  onHistory: () => void;
  /** El panel de la técnica del último set está abierto. */
  techniqueOpen: boolean;
  onTechnique: () => void;
  onTechniqueSave: (parts: number[]) => void;
}

/** La línea que explica la técnica, con los números de este ejercicio. */
function techniqueText(plan: TechniquePlan, chain: string | null, unit: Unit): string {
  switch (plan.technique) {
    case 'drop_set':
      return `Drop set en el último set: ${plan.rounds} ${plan.rounds === 1 ? 'bajada' : 'bajadas'} de un ${plan.amount} % sin descanso${chain ? ` (${chain} ${unit})` : ''}.`;
    case 'rest_pause':
      return `Rest-pause en el último set: al acabar, ${plan.amount} s de pausa y ${plan.rounds} ${plan.rounds === 1 ? 'mini-serie' : 'mini-series'} más con el mismo peso.`;
    case 'myo_reps':
      return `Myo-reps en el último set: ${plan.rounds} mini-series de ${plan.amount} reps con 3–5 respiraciones entre ellas.`;
  }
}

export const SessionExerciseCard = memo(function SessionExerciseCard({
  exercise,
  sets,
  unit,
  restSeconds,
  prelude,
  nextPendingIndex,
  onToggle,
  onReport,
  onSkip,
  onHistory,
  techniqueOpen,
  onTechnique,
  onTechniqueSave,
}: Props) {
  const doneCount = sets.filter((s) => s.done || s.skipReason !== null).length;
  const allDone = doneCount === sets.length && sets.length > 0;

  const equipment = exercise.equipment ?? exercise.exercise?.equipment;
  const meta = [
    equipment,
    exercise.targetRir == null ? null : `${exercise.targetRir} RIR`,
    `descanso ${formatRest(restSeconds)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  // La técnica va siempre en el último set y solo si tiene peso pautado: sin
  // peso no hay bajadas que calcular ni nada que repetir.
  const plan = techniqueOf(exercise);
  const last = sets[sets.length - 1];
  const techSet = plan !== null && last?.targetWeightKg != null && last.targetReps != null ? last : null;
  const drops =
    plan?.technique === 'drop_set' && techSet !== null
      ? dropWeights(
          techSet.targetWeightKg as number,
          plan.rounds,
          plan.amount,
          exercise.exercise?.loadIncrementKg ?? 2.5,
        )
      : null;
  const chain = drops === null ? null : drops.map((w) => formatNumber(w, unit)).join(' → ');

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <View style={styles.chip}>
          <Text style={styles.chipText}>{muscleLabel(exercise.muscle)}</Text>
        </View>

        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.name}>{exercise.name}</Text>
            <Text style={styles.meta}>{meta}</Text>
          </View>
          <Pressable
            onPress={onHistory}
            accessibilityRole="button"
            accessibilityLabel={`Historial de ${exercise.name}`}
            hitSlop={4}
            style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }]}
          >
            <Ionicons name="time-outline" size={21} color={palette.n400} />
          </Pressable>
          <Animated.View
            style={[styles.badge, allDone && styles.badgeDone]}
          >
            <Text style={[styles.badgeText, allDone && styles.badgeTextDone]}>
              {doneCount}/{sets.length}
            </Text>
          </Animated.View>
        </View>

        {/* La nota del coach va primero y en caja: es una instrucción, y se
            repite cada semana hasta que él la quite. */}
        {exercise.note ? (
          <View style={styles.pin}>
            <Ionicons name="pin-outline" size={15} color={color.pinText} />
            <View style={styles.pinBody}>
              <Text style={styles.pinText}>{exercise.note}</Text>
              <Text style={styles.pinWho}>Nota de tu coach</Text>
            </View>
          </View>
        ) : null}

        {/* La explicación del motor. Viaja desde el servidor tal cual: es lo que
            convierte un número en una decisión que el atleta entiende. */}
        {exercise.why ? (
          <View style={styles.why}>
            <Ionicons name="sparkles-outline" size={14} color={color.textMuted} />
            <Text style={styles.whyText}>{exercise.why}</Text>
          </View>
        ) : null}

        {plan !== null ? (
          <View style={styles.why}>
            <Ionicons name="flash-outline" size={14} color={color.tech} />
            <Text style={styles.techText}>{techniqueText(plan, chain, unit)}</Text>
          </View>
        ) : null}

        {prelude}
      </View>

      <View style={styles.tableHead}>
        <View style={{ width: SET_COLUMNS.menu }} />
        <Text style={styles.th}>PESO ({unit.toUpperCase()})</Text>
        <Text style={styles.th}>REPS</Text>
        <View style={{ width: SET_COLUMNS.result }} />
        <Text style={[styles.th, styles.thLog]}>LOG</Text>
      </View>

      {sets.map((s) => {
        const isTech = plan !== null && s === techSet;
        return (
          <View key={s.index}>
            <SetRow
              index={s.index}
              unit={unit}
              targetWeightKg={s.targetWeightKg}
              targetReps={s.targetReps}
              repsHint={repsLabel(s.repLo ?? exercise.repLo, s.repHi ?? exercise.repHi)}
              skipReason={s.skipReason}
              why={s.why}
              loggedWeightKg={s.loggedWeightKg}
              loggedReps={s.loggedReps}
              loggedSubSets={s.loggedSubSets}
              loggedLoadNote={s.loggedLoadNote}
              done={s.done}
              isNext={nextPendingIndex === s.index && !(isTech && techniqueOpen)}
              kind={exercise.backoffSets == null ? undefined : s.backoff ? 'backoff' : 'top'}
              techniqueTag={isTech ? techniqueTag(plan.technique) : undefined}
              chain={isTech && drops !== null ? `→ ${drops.slice(1).map((w) => formatNumber(w, unit)).join(' → ')}` : undefined}
              // Marcar el set con técnica abre sus partes; desmarcarlo es como cualquier otro.
              onToggle={isTech && !s.done && s.skipReason === null ? onTechnique : () => onToggle(s.index)}
              onReport={() => onReport(s.index)}
              onSkip={() => onSkip(s.index)}
            />
            {isTech && techniqueOpen && !s.done ? (
              <TechniquePanel
                plan={plan}
                weightKg={s.targetWeightKg as number}
                incrementKg={exercise.exercise?.loadIncrementKg ?? 2.5}
                targetReps={s.targetReps as number}
                unit={unit}
                onSave={onTechniqueSave}
              />
            ) : null}
          </View>
        );
      })}

    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    paddingTop: space.lg,
    paddingBottom: space.xs,
    borderBottomWidth: 1,
    borderBottomColor: color.border,
  },
  top: { paddingHorizontal: space.lg, gap: space.sm },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.chip,
    backgroundColor: color.bgSunken,
  },
  chipText: { ...type.label, color: palette.n400 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  headerText: { flex: 1, gap: 2 },
  name: { color: color.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  meta: { color: color.textMuted, fontSize: 13 },
  iconBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  badge: {
    // Al completar el ejercicio el contador se rellena: 200 ms de color, sin rebote.
    transitionProperty: ['backgroundColor', 'borderColor'],
    transitionDuration: '200ms',
    marginTop: 6,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: 'transparent',
  },
  badgeDone: { borderColor: color.accent, backgroundColor: color.bgSunken },
  badgeText: { color: color.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] },
  badgeTextDone: { color: color.onAccent },
  pin: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: color.pinBg,
    borderWidth: 1,
    borderColor: color.pinBorder,
    borderRadius: radius.chip,
  },
  pinBody: { flex: 1, gap: 2 },
  pinText: { color: color.pinText, fontSize: 13, lineHeight: 18 },
  pinWho: { color: color.textMuted, fontSize: 11 },
  why: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
  whyText: { flex: 1, color: color.textMuted, fontSize: 12.5, lineHeight: 17 },
  techText: { flex: 1, color: palette.n400, fontSize: 12.5, lineHeight: 17 },
  tableHead: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    marginTop: space.sm,
    paddingLeft: space.xs,
    paddingRight: space.md,
  },
  th: { ...type.label, flex: 1, color: color.textMuted, textAlign: 'center' },
  thLog: { flex: 0, width: SET_COLUMNS.check },
});
