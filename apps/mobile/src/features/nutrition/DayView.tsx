/**
 * El día del atleta: lo que comió contra su meta.
 *
 * Se pinta primero lo que hay en el teléfono y después se pone al día con el
 * servidor en segundo plano. Apuntar una comida nunca espera a la red: se
 * guarda local, se encola y la cola la sube cuando pueda.
 *
 * Movimiento, y por qué:
 * - Las barras crecen al apuntar una comida (indicar el cambio, 400 ms).
 * - Agregar es una hoja que se cierra arrastrándola, como la del entreno.
 * - Una comida se borra deslizándola; la lista cierra el hueco.
 * - Cambiar de día NO se anima: se hace a cada rato y solo estorbaría.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';

import type { NutritionDayOut } from '@/api/types';
import { PressScale } from '@/components/PressScale';
import { newClientId } from '@/db';
import { type LocalFood, listLocalMeals, removeLocalMeal, saveLocalMeal } from '@/db/nutrition';
import { CARD_IN, haptic } from '@/lib/motion';
import {
  type LocalMeal,
  MEALS,
  type MealSlot,
  localDay,
  mealMacros,
  shiftDay,
  sumMacros,
  viewDay,
} from '@/lib/nutrition';
import { handlePaymentRequired } from '@/stores/auth';
import { useSync } from '@/stores/sync';
import { refreshDays, refreshFoods } from '@/sync/nutrition';
import { enqueueMeal, enqueueMealDelete } from '@/sync/queue';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { AddMealSheet } from './AddMealSheet';
import { BodyPanel } from './ProfileView';
import { MealRow } from './MealRow';

const MEAL_LABEL: Record<MealSlot, string> = {
  desayuno: 'Desayuno',
  almuerzo: 'Almuerzo',
  cena: 'Cena',
  merienda: 'Merienda',
};

export function DayView({ athleteId }: { athleteId: string }) {
  const sync = useSync((s) => s.sync);
  // null = hoy (ver viewDay): la fecha no se congela al montar la pestaña.
  const [selected, setSelected] = useState<string | null>(null);
  const day = viewDay(selected);
  const today = localDay();
  const goTo = (next: string) => setSelected(next === localDay() ? null : next);
  const [meals, setMeals] = useState<LocalMeal[]>([]);
  const [info, setInfo] = useState<Record<string, NutritionDayOut>>({});
  const [adding, setAdding] = useState<MealSlot | null>(null);
  const [editingBody, setEditingBody] = useState(false);

  const loadLocal = useCallback(async () => setMeals(await listLocalMeals(day)), [day]);

  const refresh = useCallback(
    async (from: string, to: string) => {
      try {
        await refreshFoods();
        const days = await refreshDays(athleteId, from, to);
        if (days) {
          setInfo((prev) => ({ ...prev, ...Object.fromEntries(days.map((d) => [d.day, d])) }));
        }
      } catch (e) {
        handlePaymentRequired(e);
      }
      await loadLocal();
    },
    [athleteId, loadLocal],
  );

  // Al entrar a la pestaña y al volver la app del fondo: la última semana.
  const refreshWeek = useCallback(() => {
    const now = localDay();
    void refresh(shiftDay(now, -6), now);
  }, [refresh]);
  useFocusEffect(refreshWeek);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshWeek();
    });
    return () => sub.remove();
  }, [refreshWeek]);

  // Al moverse a un día que no se trajo todavía. Hoy ya lo trae el foco.
  useEffect(() => {
    void loadLocal();
    if (day !== localDay() && !(day in info)) void refresh(day, day);
  }, [day]);

  const add = async (slot: MealSlot, food: LocalFood, grams: number) => {
    const clientId = newClientId();
    const eatenOn = viewDay(selected);
    await saveLocalMeal({
      clientId,
      eatenOn,
      meal: slot,
      foodId: food.id,
      foodName: food.name,
      grams,
      ...mealMacros(food, grams),
    });
    await enqueueMeal(athleteId, { clientId, eatenOn, meal: slot, foodId: food.id, grams });
    // La hoja se cierra sola al terminar de bajar (onClose): no se corta aquí.
    await loadLocal();
    void sync();
  };

  const remove = useCallback(
    async (m: LocalMeal) => {
      await removeLocalMeal(m.clientId);
      await enqueueMealDelete(athleteId, m.clientId);
      await loadLocal();
      void sync();
    },
    [athleteId, loadLocal, sync],
  );

  /** Mantener presionado: lo mismo que deslizar, pero preguntando antes. */
  const askRemove = useCallback(
    (m: LocalMeal) => {
      Alert.alert('Borrar comida', `¿Quitar ${m.foodName} (${m.grams} g)?`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Borrar', style: 'destructive', onPress: () => void remove(m) },
      ]);
    },
    [remove],
  );

  const dayInfo = info[day];
  const totals = sumMacros(meals);
  const targets = dayInfo?.targets ?? null;

  if (editingBody) {
    return (
      <Animated.View entering={CARD_IN} style={styles.section}>
        <Text style={styles.formTitle}>Perfil corporal</Text>
        <Text style={styles.formSub}>Con esto se calculan tus metas</Text>
        <BodyPanel
          athleteId={athleteId}
          onSaved={() => {
            setEditingBody(false);
            refreshWeek();
          }}
          onChanged={refreshWeek}
        />
        <Pressable onPress={() => setEditingBody(false)} accessibilityRole="button" hitSlop={8} style={styles.backLink}>
          <Text style={styles.link}>Volver</Text>
        </Pressable>
      </Animated.View>
    );
  }

  const left = targets ? Math.round(targets.kcal - totals.kcal) : null;

  return (
    <View style={styles.section}>
      <View style={styles.dayNav}>
        <Pressable
          onPress={() => goTo(shiftDay(day, -1))}
          accessibilityRole="button"
          accessibilityLabel="Día anterior"
          hitSlop={12}
        >
          <Ionicons name="chevron-back" size={22} color={color.text} />
        </Pressable>
        <View style={styles.dayCenter}>
          <Text style={styles.dayTitle}>{day === today ? 'Hoy' : day}</Text>
          {dayInfo ? (
            <Text style={[styles.dayTag, dayInfo.trainingDay && styles.dayTagTraining]}>
              {dayInfo.trainingDay ? 'DÍA DE ENTRENO' : 'DESCANSO'}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => day < today && goTo(shiftDay(day, 1))}
          disabled={day >= today}
          accessibilityRole="button"
          accessibilityLabel="Día siguiente"
          hitSlop={12}
          style={day >= today && styles.off}
        >
          <Ionicons name="chevron-forward" size={22} color={color.text} />
        </Pressable>
      </View>

      {targets && left !== null ? (
        <View style={styles.summary}>
          <View style={styles.remaining}>
            <Text style={[styles.bigNumber, left < 0 && styles.over]}>{Math.abs(left)}</Text>
            <Text style={styles.bigLabel}>{left < 0 ? 'kcal de más' : 'kcal te quedan'}</Text>
          </View>
          <Bar label="Calorías" value={totals.kcal} target={targets.kcal} unit="kcal" />
          <Bar label="Proteína" value={totals.proteinG} target={targets.proteinG} unit="g" />
          <View style={styles.row}>
            <View style={styles.grow}>
              <Bar label="Carbos" value={totals.carbsG} target={targets.carbsG} unit="g" thin />
            </View>
            <View style={styles.grow}>
              <Bar label="Grasa" value={totals.fatG} target={targets.fatG} unit="g" thin />
            </View>
          </View>
        </View>
      ) : (
        <PressScale onPress={() => setEditingBody(true)} accessibilityRole="button" style={styles.notice}>
          <Text style={styles.noticeText}>
            {dayInfo
              ? 'Completa tu perfil para ver tus metas.'
              : 'Sin señal: las metas aparecen cuando el teléfono se conecte.'}
          </Text>
          <Text style={styles.help}>
            Llevas {totals.kcal} kcal y {totals.proteinG} g de proteína.
          </Text>
        </PressScale>
      )}

      {MEALS.map((slot) => {
        const items = meals.filter((m) => m.meal === slot);
        return (
          <View key={slot} style={styles.meal}>
            <View style={styles.mealHead}>
              <Text style={styles.sectionLabel}>{MEAL_LABEL[slot]}</Text>
              <Text style={styles.help}>{Math.round(sumMacros(items).kcal)} kcal</Text>
              <PressScale
                onPress={() => {
                  haptic.step();
                  setAdding(slot);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Agregar a ${MEAL_LABEL[slot]}`}
                hitSlop={12}
                style={styles.addBtn}
              >
                <Ionicons name="add" size={20} color={color.onAccent} />
              </PressScale>
            </View>
            {items.map((m) => (
              <MealRow
                key={m.clientId}
                meal={m}
                onDelete={(x) => void remove(x)}
                onAskDelete={askRemove}
              />
            ))}
          </View>
        );
      })}

      <Pressable onPress={() => setEditingBody(true)} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>Perfil corporal y peso</Text>
      </Pressable>

      <AddMealSheet
        slot={adding}
        onSave={(slot, food, grams) => void add(slot, food, grams)}
        onClose={() => setAdding(null)}
      />
    </View>
  );
}

/**
 * Barra de progreso. El relleno es absoluto y sin hijos: animar su ancho no
 * mueve nada más, y conserva el radio que un scaleX deformaría. Es una
 * transición CSS: corre en el hilo de UI sin valores compartidos.
 */
function Bar({
  label,
  value,
  target,
  unit,
  thin,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
  thin?: boolean;
}) {
  const share = target > 0 ? Math.min(value / target, 1) : 0;
  const over = target > 0 && value > target;
  return (
    <View style={styles.bar}>
      <View style={styles.barHead}>
        <Text style={thin ? styles.help : styles.barLabel}>{label}</Text>
        <Text style={thin ? styles.help : styles.barValue}>
          {Math.round(value)} / {target} {unit}
        </Text>
      </View>
      <View style={[styles.barTrack, thin && styles.barThin]}>
        <Animated.View
          style={[
            styles.barFill,
            { width: `${share * 100}%`, backgroundColor: over ? color.danger : color.accent },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.lg },
  row: { flexDirection: 'row', gap: space.md },
  grow: { flex: 1 },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayCenter: { alignItems: 'center' },
  dayTitle: { ...type.heading, color: color.text },
  dayTag: { ...type.label, color: color.textMuted },
  dayTagTraining: { color: color.accent },
  summary: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
  },
  remaining: { alignItems: 'center', marginBottom: space.xs },
  bigNumber: { color: color.text, fontSize: 44, fontWeight: '800', letterSpacing: -1 },
  over: { color: color.danger },
  bigLabel: { ...type.label, color: color.textMuted },
  bar: { gap: space.xs },
  barHead: { flexDirection: 'row', justifyContent: 'space-between' },
  barLabel: { ...type.meta, color: color.text },
  barValue: { fontSize: 15, fontWeight: '600', color: color.text },
  barTrack: { height: 10, backgroundColor: palette.n900, borderRadius: radius.chip, overflow: 'hidden' },
  barThin: { height: 6 },
  barFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: radius.chip,
    transitionProperty: ['width', 'backgroundColor'],
    transitionDuration: 400,
    transitionTimingFunction: 'ease-out',
  },
  notice: {
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    gap: space.xs,
  },
  noticeText: { ...type.body, color: color.text },
  meal: { gap: space.xs },
  mealHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  sectionLabel: { ...type.label, color: color.textMuted, flex: 1 },
  addBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: color.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  help: { ...type.meta, color: color.textMuted },
  link: { ...type.meta, color: color.accent, paddingVertical: space.sm },
  formTitle: { ...type.title, color: color.text, textAlign: 'center' },
  formSub: { ...type.meta, color: color.textMuted, textAlign: 'center', marginTop: -space.md },
  backLink: { alignSelf: 'center' },
  off: { opacity: 0.3 },
});
