/**
 * El día del atleta: lo que comió contra su meta.
 *
 * Se pinta primero lo que hay en el teléfono y después se pone al día con el
 * servidor en segundo plano. Apuntar una comida nunca espera a la red: se
 * guarda local, se encola y la cola la sube cuando pueda.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { NutritionDayOut } from '@/api/types';
import { newClientId } from '@/db';
import { type LocalFood, listLocalMeals, removeLocalMeal, saveLocalMeal } from '@/db/nutrition';
import { handlePaymentRequired } from '@/stores/auth';
import { useSync } from '@/stores/sync';
import { enqueueMeal, enqueueMealDelete } from '@/sync/queue';
import { refreshDays, refreshFoods } from '@/sync/nutrition';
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
import { color, palette, radius, space, type } from '@/theme/tokens';

import { BodyPanel } from './BodyForm';
import { FoodSearch } from './FoodSearch';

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
    const day = viewDay(selected);
    await saveLocalMeal({
      clientId,
      eatenOn: day,
      meal: slot,
      foodId: food.id,
      foodName: food.name,
      grams,
      ...mealMacros(food, grams),
    });
    await enqueueMeal(athleteId, { clientId, eatenOn: day, meal: slot, foodId: food.id, grams });
    setAdding(null);
    await loadLocal();
    void sync();
  };

  const remove = (m: LocalMeal) => {
    Alert.alert('Borrar comida', `¿Quitar ${m.foodName} (${m.grams} g)?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await removeLocalMeal(m.clientId);
            await enqueueMealDelete(athleteId, m.clientId);
            await loadLocal();
            void sync();
          })();
        },
      },
    ]);
  };

  const dayInfo = info[day];
  const totals = sumMacros(meals);
  const targets = dayInfo?.targets ?? null;

  if (editingBody) {
    return (
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Perfil corporal</Text>
        <BodyPanel
          athleteId={athleteId}
          onSaved={() => {
            setEditingBody(false);
            refreshWeek();
          }}
        />
        <Pressable onPress={() => setEditingBody(false)} accessibilityRole="button">
          <Text style={styles.link}>Volver</Text>
        </Pressable>
      </View>
    );
  }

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
            <Text style={styles.dayTag}>{dayInfo.trainingDay ? 'DÍA DE ENTRENO' : 'DESCANSO'}</Text>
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

      {targets ? (
        <View style={styles.bars}>
          <Bar label="Calorías" value={totals.kcal} target={targets.kcal} unit="kcal" />
          <Bar label="Proteína" value={totals.proteinG} target={targets.proteinG} unit="g" />
          <Text style={styles.help}>
            Carbos {totals.carbsG}/{targets.carbsG} g · Grasa {totals.fatG}/{targets.fatG} g
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={() => setEditingBody(true)}
          accessibilityRole="button"
          style={styles.notice}
        >
          <Text style={styles.noticeText}>
            {dayInfo
              ? 'Completa tu perfil para ver tus metas.'
              : 'Sin señal: las metas aparecen cuando el teléfono se conecte.'}
          </Text>
          <Text style={styles.help}>
            Hoy llevas {totals.kcal} kcal y {totals.proteinG} g de proteína.
          </Text>
        </Pressable>
      )}

      {MEALS.map((slot) => {
        const items = meals.filter((m) => m.meal === slot);
        return (
          <View key={slot} style={styles.meal}>
            <View style={styles.mealHead}>
              <Text style={styles.sectionLabel}>{MEAL_LABEL[slot]}</Text>
              <Text style={styles.help}>{sumMacros(items).kcal} kcal</Text>
              <Pressable
                onPress={() => setAdding(slot)}
                accessibilityRole="button"
                accessibilityLabel={`Agregar a ${MEAL_LABEL[slot]}`}
                hitSlop={12}
              >
                <Ionicons name="add-circle-outline" size={24} color={color.accent} />
              </Pressable>
            </View>
            {items.map((m) => (
              <Pressable
                key={m.clientId}
                onLongPress={() => remove(m)}
                accessibilityHint="Mantén presionado para borrar"
                style={({ pressed }) => [styles.item, pressed && styles.pressed]}
              >
                <Text style={styles.itemName}>{m.foodName}</Text>
                <Text style={styles.help}>
                  {m.grams} g · {m.kcal} kcal · {m.proteinG} g prot.
                </Text>
              </Pressable>
            ))}
            {adding === slot ? (
              <FoodSearch
                onSave={(food, grams) => void add(slot, food, grams)}
                onCancel={() => setAdding(null)}
              />
            ) : null}
          </View>
        );
      })}

      <Pressable onPress={() => setEditingBody(true)} accessibilityRole="button">
        <Text style={styles.link}>Perfil corporal y peso</Text>
      </Pressable>
    </View>
  );
}

function Bar({
  label,
  value,
  target,
  unit,
}: {
  label: string;
  value: number;
  target: number;
  unit: string;
}) {
  const share = target > 0 ? Math.min(value / target, 1) : 0;
  const over = target > 0 && value > target;
  return (
    <View style={styles.bar}>
      <View style={styles.barHead}>
        <Text style={styles.barLabel}>{label}</Text>
        <Text style={styles.barValue}>
          {Math.round(value)} / {target} {unit}
        </Text>
      </View>
      <View style={styles.barTrack}>
        <View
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
  section: { gap: space.md },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayCenter: { alignItems: 'center' },
  dayTitle: { ...type.heading, color: color.text },
  dayTag: { ...type.label, color: color.textMuted },
  bars: { gap: space.sm },
  bar: { gap: space.xs },
  barHead: { flexDirection: 'row', justifyContent: 'space-between' },
  barLabel: { ...type.meta, color: color.text },
  barValue: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], color: color.text },
  barTrack: { height: 8, backgroundColor: palette.n900, borderRadius: radius.chip },
  barFill: { height: 8, borderRadius: radius.chip },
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
  item: {
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  itemName: { ...type.body, color: color.text },
  pressed: { backgroundColor: color.rowHighlight },
  help: { ...type.meta, color: color.textMuted },
  link: { ...type.meta, color: color.accent, paddingVertical: space.sm },
  off: { opacity: 0.3 },
});
