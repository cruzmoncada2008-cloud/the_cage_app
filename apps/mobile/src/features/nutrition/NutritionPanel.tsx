/**
 * La nutrición de un atleta, vista por su coach (ficha en Clientes).
 *
 * El coach pauta la fase y, si quiere, fija las metas a mano; ve el diario de
 * la última semana día por día. Trabaja con señal: aquí no hay cola.
 *
 * Mismo lenguaje que la pestaña Comida del atleta (referencia:
 * OpenNutriTracker): el resumen de hoy con su anillo, y filas con icono.
 */

import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import {
  getBody,
  getNutritionPlan,
  listWeights,
  nutritionDays,
  putNutritionPlan,
} from '@/api/endpoints';
import type {
  BodyOut,
  NutritionDayOut,
  NutritionPhase,
  NutritionPlanOut,
  WeightOut,
} from '@/api/types';
import { Ionicons } from '@expo/vector-icons';
import { localDay, shiftDay } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { DaySummary } from './DaySummary';
import { FoodEditor } from './FoodEditor';
import { Segmented } from './Segmented';
import { TrendView } from './TrendView';

const PHASES: { value: NutritionPhase; label: string }[] = [
  { value: 'mantener', label: 'Mantener' },
  { value: 'volumen', label: 'Volumen' },
  { value: 'definicion', label: 'Definición' },
];

const ACTIVITY_LABEL: Record<BodyOut['activityLevel'], string> = {
  sedentario: 'sedentario',
  poco_activo: 'poco activo',
  activo: 'activo',
  muy_activo: 'muy activo',
};

type TargetKey = Exclude<keyof NutritionPlanOut, 'phase' | 'targetWeightKg' | 'weeklyRateKg'>;

/** kg por semana. "Según la fase" = null: manda el ajuste fijo de la fase. */
const RATES: { value: string; label: string }[] = [
  { value: 'fase', label: 'Según la fase' },
  { value: '-0.75', label: '−0.75' },
  { value: '-0.5', label: '−0.5' },
  { value: '-0.25', label: '−0.25' },
  { value: '0.25', label: '+0.25' },
  { value: '0.5', label: '+0.5' },
];

const TARGET_ROWS: { label: string; training: TargetKey; rest: TargetKey }[] = [
  { label: 'kcal', training: 'trainingKcal', rest: 'restKcal' },
  { label: 'Proteína g', training: 'trainingProteinG', rest: 'restProteinG' },
  { label: 'Carbos g', training: 'trainingCarbsG', rest: 'restCarbsG' },
  { label: 'Grasa g', training: 'trainingFatG', rest: 'restFatG' },
];

interface Snapshot {
  plan: NutritionPlanOut;
  body: BodyOut | null;
  weight: WeightOut | null;
  days: NutritionDayOut[];
}

export function NutritionPanel({ athleteId }: { athleteId: string }) {
  const remote = useRemote<Snapshot>(
    useCallback(async () => {
      const today = localDay();
      const [plan, body, weights, days] = await Promise.all([
        getNutritionPlan(athleteId),
        getBody(athleteId),
        listWeights(athleteId, 1),
        nutritionDays(athleteId, shiftDay(today, -6), today),
      ]);
      return { plan, body, weight: weights[0] ?? null, days: days.reverse() };
    }, [athleteId]),
    [athleteId],
  );
  const [showFoods, setShowFoods] = useState(false);
  const [showTrend, setShowTrend] = useState(false);

  return (
    <View style={styles.panel}>
      <Text style={styles.sectionLabel}>Nutrición</Text>
      {remote.loading && !remote.data ? <Text style={styles.help}>Cargando…</Text> : null}
      {remote.error ? <Text style={styles.error}>{remote.error}</Text> : null}
      {remote.data ? (
        <>
          <BodyLine body={remote.data.body} weight={remote.data.weight} />
          {remote.data.days[0]?.targets ? (
            <DaySummary totals={remote.data.days[0].totals} targets={remote.data.days[0].targets} forCoach />
          ) : null}
          <PlanEditor athleteId={athleteId} plan={remote.data.plan} onSaved={remote.reload} />
          <Week days={remote.data.days} />
        </>
      ) : null}
      <Pressable onPress={() => setShowTrend((v) => !v)} accessibilityRole="button">
        <Text style={styles.link}>{showTrend ? 'Cerrar tendencia' : 'Tendencia: peso y semanas'}</Text>
      </Pressable>
      {showTrend ? <TrendView athleteId={athleteId} /> : null}
      <Pressable onPress={() => setShowFoods((v) => !v)} accessibilityRole="button">
        <Text style={styles.link}>{showFoods ? 'Cerrar alimentos del gym' : 'Alimentos del gym'}</Text>
      </Pressable>
      {showFoods ? <FoodEditor /> : null}
    </View>
  );
}

function BodyLine({ body, weight }: { body: BodyOut | null; weight: WeightOut | null }) {
  if (body === null) {
    return <Text style={styles.help}>Todavía no llenó su perfil corporal: no hay metas.</Text>;
  }
  return (
    <Text style={styles.help}>
      {body.sex === 'm' ? 'Hombre' : 'Mujer'} · {body.heightCm} cm · nació {body.birthdate} ·{' '}
      {ACTIVITY_LABEL[body.activityLevel]}
      {weight ? ` · ${weight.kg} kg el ${weight.measuredOn}` : ' · sin peso'}
    </Text>
  );
}

function PlanEditor({
  athleteId,
  plan,
  onSaved,
}: {
  athleteId: string;
  plan: NutritionPlanOut;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState(plan);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => setDraft(plan), [plan]);

  const setTarget = (key: TargetKey, text: string) => {
    const n = text.trim() === '' ? null : Math.round(Number(text));
    setDraft((d) => ({ ...d, [key]: n !== null && Number.isFinite(n) && n >= 0 ? n : null }));
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await putNutritionPlan(athleteId, draft);
      setMessage('Guardado.');
      onSaved();
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'No se pudo guardar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.block}>
      <Segmented
        label="Fase"
        options={PHASES}
        value={draft.phase}
        onChange={(phase) => setDraft((d) => ({ ...d, phase }))}
      />
      <Segmented
        label="Ritmo (kg por semana)"
        options={RATES}
        columns={3}
        value={draft.weeklyRateKg === null ? 'fase' : String(draft.weeklyRateKg)}
        onChange={(v) => setDraft((d) => ({ ...d, weeklyRateKg: v === 'fase' ? null : Number(v) }))}
      />
      <View style={styles.tableRow}>
        <Text style={styles.cellLabel}>Peso objetivo kg</Text>
        <TextInput
          style={styles.cellInput}
          value={draft.targetWeightKg === null ? '' : String(draft.targetWeightKg)}
          onChangeText={(t) => {
            const n = Number(t.replace(',', '.'));
            setDraft((d) => ({
              ...d,
              targetWeightKg: t.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null,
            }));
          }}
          keyboardType="decimal-pad"
          placeholder="—"
          placeholderTextColor={color.textFaint}
          accessibilityLabel="Peso objetivo en kilos"
        />
      </View>
      <Text style={styles.help}>Vacío = lo calcula la app. Lo que escribas manda.</Text>
      <View style={styles.tableHead}>
        <Text style={[styles.cellLabel, styles.th]} />
        <Text style={styles.th}>Entreno</Text>
        <Text style={styles.th}>Descanso</Text>
      </View>
      {TARGET_ROWS.map((r) => (
        <View key={r.label} style={styles.tableRow}>
          <Text style={styles.cellLabel}>{r.label}</Text>
          {[r.training, r.rest].map((key) => (
            <TextInput
              key={key}
              style={styles.cellInput}
              value={draft[key] === null ? '' : String(draft[key])}
              onChangeText={(t) => setTarget(key, t)}
              keyboardType="number-pad"
              placeholder="auto"
              placeholderTextColor={color.textFaint}
              accessibilityLabel={`${r.label} ${key.startsWith('training') ? 'entreno' : 'descanso'}`}
            />
          ))}
        </View>
      ))}
      {message ? <Text style={styles.help}>{message}</Text> : null}
      <Pressable
        onPress={() => void save()}
        disabled={busy}
        accessibilityRole="button"
        style={({ pressed }) => [styles.primary, (pressed || busy) && styles.primaryPressed]}
      >
        <Text style={styles.primaryText}>{busy ? 'GUARDANDO…' : 'GUARDAR METAS'}</Text>
      </Pressable>
    </View>
  );
}

function Week({ days }: { days: NutritionDayOut[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={styles.block}>
      <Text style={styles.sectionLabel}>Últimos 7 días</Text>
      {days.map((d) => (
        <View key={d.day}>
          <Pressable
            onPress={() => setOpen(open === d.day ? null : d.day)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.dayRow, pressed && styles.pressed]}
          >
            <View style={styles.iconChip}>
              <Ionicons
                name={d.trainingDay ? 'barbell-outline' : 'moon-outline'}
                size={16}
                color={d.trainingDay ? color.accent : color.textMuted}
              />
            </View>
            <View style={styles.dayText}>
              <Text style={styles.dayDate}>{d.day}</Text>
              <Text style={styles.dayKind}>{d.trainingDay ? 'Entreno' : 'Descanso'}</Text>
            </View>
            <Text style={styles.dayNums}>
              {Math.round(d.totals.kcal)}
              {d.targets ? `/${d.targets.kcal}` : ''} kcal · {Math.round(d.totals.proteinG)}
              {d.targets ? `/${d.targets.proteinG}` : ''} g
            </Text>
          </Pressable>
          {open === d.day ? (
            d.meals.length === 0 ? (
              <Text style={styles.help}>No registró comidas.</Text>
            ) : (
              d.meals.map((m) => (
                <Text key={m.clientId} style={styles.help}>
                  {m.meal} · {m.foodName} · {m.grams} g · {m.kcal} kcal · {m.proteinG} g prot.
                </Text>
              ))
            )
          ) : null}
          {open === d.day ? (
            <>
              {d.activities.map((a) => (
                <Text key={a.clientId} style={styles.help}>
                  Actividad · {a.name} · {a.minutes} min · +{a.kcal} kcal
                </Text>
              ))}
              <Text style={styles.help}>
                Agua · {(d.waterMl / 1000).toFixed(2)}
                {d.waterGoalMl ? ` / ${(d.waterGoalMl / 1000).toFixed(1)}` : ''} L
              </Text>
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: space.md, marginTop: space.xl },
  block: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sectionLabel: { ...type.label, color: color.textMuted },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
  link: { ...type.meta, color: color.accent, paddingVertical: space.sm },
  tableHead: { flexDirection: 'row', gap: space.sm },
  tableRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  th: { ...type.label, color: color.textMuted, flex: 1, textAlign: 'center' },
  cellLabel: { ...type.meta, color: color.text, width: 90 },
  cellInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 15,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.chip,
    textAlign: 'center',
  },
  primary: {
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.chip,
  },
  primaryPressed: { backgroundColor: palette.accentEdge },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
  dayRow: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: { gap: 2 },
  dayDate: { ...type.meta, color: color.text },
  dayKind: { ...type.meta, color: color.textMuted },
  dayNums: { ...type.meta, color: color.text, flex: 1, textAlign: 'right' },
  pressed: { backgroundColor: color.rowHighlight },
});
