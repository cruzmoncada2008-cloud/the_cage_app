/**
 * El día del atleta: lo que comió contra su meta.
 *
 * Se pinta primero lo que hay en el teléfono y después se pone al día con el
 * servidor en segundo plano. Apuntar una comida nunca espera a la red: se
 * guarda local, se encola y la cola la sube cuando pueda.
 *
 * Toma como referencia la pantalla del día de OpenNutriTracker: arriba el
 * anillo de calorías con lo comido y la meta, y por cada momento del día una
 * fila de tarjetas que termina en "+". Tocar una tarjeta abre su detalle.
 *
 * Movimiento, y por qué:
 * - El anillo y las barras crecen al apuntar una comida (indicar el cambio).
 * - Agregar y ver una comida son hojas que se cierran arrastrándolas.
 * - Cambiar de día NO se anima: se hace a cada rato y solo estorbaría.
 */

import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated from 'react-native-reanimated';

import type { ActivityCatalogOut, FastingIO, NutritionDayOut, WaterOut } from '@/api/types';
import { ApiError } from '@/api/client';
import { nutritionDays } from '@/api/endpoints';
import { PressScale } from '@/components/PressScale';
import { newClientId, readSetting, writeSetting } from '@/db';
import { type LocalFood, listLocalMeals, removeLocalMeal, saveLocalMeal } from '@/db/nutrition';
import { CARD_IN } from '@/lib/motion';
import {
  type LocalMeal,
  MEALS,
  type MealSlot,
  copyMeal,
  daysToCsv,
  localDay,
  mergeEntries,
  pendingTracking,
  stepsToWalkMinutes,
  mealMacros,
  shiftDay,
  sumMacros,
  viewDay,
} from '@/lib/nutrition';
import { handlePaymentRequired } from '@/stores/auth';
import { useSync } from '@/stores/sync';
import type { UnsentRow } from '@/lib/unsent';
import {
  activityCatalogCached,
  currentFast,
  refreshDays,
  refreshFoods,
  saveCurrentFast,
} from '@/sync/nutrition';
import { connectHealth, healthAvailable, healthConnected, stepsToday } from '@/sync/health';
import { enqueueMeal, enqueueMealDelete, enqueueNutri, unsentRows } from '@/sync/queue';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { AddMealSheet } from './AddMealSheet';
import { BodyPanel } from './ProfileView';
import { DaySummary } from './DaySummary';
import { MealDetailSheet, MealSection } from './MealSection';
import { TrendView } from './TrendView';
import {
  ActivitiesCard,
  AddActivitySheet,
  type DayActivity,
  FastingCard,
  type StepsState,
  MicrosCard,
  WaterCard,
} from './Tracking';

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
  const [viewing, setViewing] = useState<LocalMeal | null>(null);
  const [rows, setRows] = useState<UnsentRow[]>([]);
  const [catalog, setCatalog] = useState<ActivityCatalogOut[]>([]);
  const [addingActivity, setAddingActivity] = useState(false);
  const [fast, setFast] = useState<FastingIO | null>(null);
  const [showTrend, setShowTrend] = useState(false);
  const [steps, setSteps] = useState<StepsState>(null);

  /** Los pasos de hoy, sin pedir permiso: eso solo al tocar "Ver tus pasos". */
  const loadSteps = useCallback(async () => {
    if (!(await healthAvailable())) return setSteps(null);
    if (!(await healthConnected())) return setSteps('off');
    setSteps(await stepsToday());
  }, []);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const loadLocal = useCallback(async () => {
    setMeals(await listLocalMeals(day));
    setRows(await unsentRows());
  }, [day]);

  // Una vez: la lista de actividades y el ayuno en curso.
  useEffect(() => {
    void activityCatalogCached().then(setCatalog).catch(handlePaymentRequired);
    void currentFast(athleteId).then(setFast).catch(handlePaymentRequired);
  }, [athleteId]);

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

  /**
   * Después de encolar algo: pintarlo, subirlo y traer ese día del servidor.
   * Lo que ya subió deja de estar pendiente, y lo que calcula el servidor
   * (metas con actividades, micronutrientes) solo llega trayendo el día. Sin
   * señal no cambia nada: lo pendiente se sigue viendo.
   */
  const pushed = useCallback(
    async (d: string) => {
      await loadLocal();
      await sync();
      await refresh(d, d);
    },
    [loadLocal, sync, refresh],
  );

  // Cuando la cola sube algo por su cuenta (al volver la app, o en el intento
  // de cada minuto) también hay que traer el día: si no, lo apuntado sin señal
  // se quedaba en "subiendo…" y la meta no sumaba la actividad.
  const lastSyncedAt = useSync((s) => s.lastSyncedAt);
  useEffect(() => {
    if (lastSyncedAt !== null) void refresh(day, day);
  }, [lastSyncedAt]);

  // Al entrar a la pestaña y al volver la app del fondo: la última semana.
  const refreshWeek = useCallback(() => {
    const now = localDay();
    void refresh(shiftDay(now, -6), now);
  }, [refresh]);
  useFocusEffect(refreshWeek);
  useFocusEffect(
    useCallback(() => {
      void loadSteps();
    }, [loadSteps]),
  );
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
    await pushed(eatenOn);
  };

  /**
   * Guarda una comida (nueva o cambiada) en el teléfono y la encola. El mismo
   * `clientId` reemplaza a la anterior: el servidor hace upsert.
   */
  const store = useCallback(
    async (m: LocalMeal) => {
      await saveLocalMeal(m);
      await enqueueMeal(athleteId, {
        clientId: m.clientId,
        eatenOn: m.eatenOn,
        meal: m.meal,
        foodId: m.foodId,
        grams: m.grams,
      });
      await pushed(m.eatenOn);
    },
    [athleteId, pushed],
  );

  const remove = useCallback(
    async (m: LocalMeal) => {
      await removeLocalMeal(m.clientId);
      await enqueueMealDelete(athleteId, m.clientId);
      await pushed(m.eatenOn);
    },
    [athleteId, pushed],
  );

  /** Agua, actividades y ayuno: a la cola, y se pinta con lo pendiente. */
  const track = async (
    entity: 'water' | 'activity' | 'fasting',
    method: 'POST' | 'DELETE',
    clientId: string,
    body?: unknown,
    view?: unknown,
  ) => {
    const base = { water: 'water', activity: 'activities', fasting: 'fasting' }[entity];
    const path = `/athletes/${athleteId}/${base}`;
    await enqueueNutri(
      method === 'DELETE'
        ? { entity, method, clientId, path: `${path}/${clientId}` }
        : { entity, method, clientId, path, body, view },
    );
    await pushed(day);
  };

  const addActivity = (a: ActivityCatalogOut, minutes: number) => {
    const clientId = newClientId();
    void track('activity', 'POST', clientId, { clientId, day, activity: a.code, minutes }, { name: a.name });
  };

  /**
   * Los pasos como una caminata. Un solo `clientId` por día: si se toca otra
   * vez más tarde, la caminata se actualiza con los pasos nuevos, no se duplica.
   */
  const addSteps = async (count: number) => {
    const key = `steps_client_${day}`;
    const clientId = (await readSetting(key)) ?? newClientId();
    await writeSetting(key, clientId);
    await track(
      'activity',
      'POST',
      clientId,
      { clientId, day, activity: 'caminar', minutes: stepsToWalkMinutes(count) },
      { name: 'Caminar (pasos)' },
    );
  };

  const startFast = async (goalHours: number) => {
    const f: FastingIO = {
      clientId: newClientId(),
      startedAt: new Date().toISOString(),
      endedAt: null,
      goalHours,
    };
    await saveCurrentFast(f);
    setFast(f);
    await track('fasting', 'POST', f.clientId, f);
  };

  const endFast = async (f: FastingIO) => {
    await saveCurrentFast(null);
    setFast(null);
    await track('fasting', 'POST', f.clientId, { ...f, endedAt: new Date().toISOString() });
  };

  /** Los últimos 30 días del servidor, como CSV, al menú de compartir del teléfono. */
  const exportCsv = async () => {
    setExportMsg('Preparando…');
    try {
      const now = localDay();
      const days = await nutritionDays(athleteId, shiftDay(now, -29), now);
      await Share.share({ title: 'Comida - últimos 30 días', message: daysToCsv(days) });
      setExportMsg(null);
    } catch (e) {
      setExportMsg(
        e instanceof ApiError && e.offline ? 'Para exportar hace falta señal.' : 'No se pudo exportar.',
      );
    }
  };

  const dayInfo = info[day];
  const water = mergeEntries<WaterOut>(dayInfo?.water ?? [], pendingTracking(rows, 'water'), day);
  const activities = mergeEntries<DayActivity>(
    dayInfo?.activities ?? [],
    pendingTracking(rows, 'activity'),
    day,
  );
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

      {targets ? (
        <DaySummary totals={totals} targets={targets} />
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

      {MEALS.map((slot) => (
        <MealSection
          key={slot}
          title={MEAL_LABEL[slot]}
          meals={meals.filter((m) => m.meal === slot)}
          onAdd={() => setAdding(slot)}
          onOpen={setViewing}
        />
      ))}

      <ActivitiesCard
        activities={activities}
        extraKcal={dayInfo?.activityKcal ?? 0}
        onAdd={() => setAddingActivity(true)}
        onRemove={(a) => void track('activity', 'DELETE', a.clientId)}
        steps={day === today ? steps : null}
        onConnectHealth={() => void connectHealth().then(loadSteps)}
        onAddSteps={(n) => void addSteps(n)}
      />
      <WaterCard
        entries={water}
        goalMl={dayInfo?.waterGoalMl ?? null}
        onAdd={(ml) => {
          const clientId = newClientId();
          void track('water', 'POST', clientId, { clientId, day, ml });
        }}
        onUndo={(w) => void track('water', 'DELETE', w.clientId)}
      />
      {dayInfo ? <MicrosCard micros={dayInfo.micros} meals={meals.length} /> : null}
      {day === today ? (
        <FastingCard current={fast} onStart={(h) => void startFast(h)} onEnd={(f) => void endFast(f)} />
      ) : null}

      <Pressable onPress={() => setEditingBody(true)} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>Perfil corporal y peso</Text>
      </Pressable>
      <Pressable onPress={() => setShowTrend((v) => !v)} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>{showTrend ? 'Cerrar tendencia' : 'Tendencia: peso y semanas'}</Text>
      </Pressable>
      {showTrend ? <TrendView athleteId={athleteId} /> : null}
      <Pressable onPress={() => void exportCsv()} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>Exportar últimos 30 días (CSV)</Text>
      </Pressable>
      {exportMsg ? <Text style={styles.help}>{exportMsg}</Text> : null}

      <AddMealSheet
        slot={adding}
        onSave={(slot, food, grams) => void add(slot, food, grams)}
        onClose={() => setAdding(null)}
      />
      <AddActivitySheet
        visible={addingActivity}
        catalog={catalog}
        onSave={addActivity}
        onClose={() => setAddingActivity(false)}
      />
      <MealDetailSheet
        meal={viewing}
        today={today}
        onSave={(m) => void store(m)}
        onCopy={(m) => void store(copyMeal(m, localDay(), m.meal, newClientId()))}
        onDelete={(m) => void remove(m)}
        onClose={() => setViewing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.lg },
  dayNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dayCenter: { alignItems: 'center' },
  dayTitle: { ...type.heading, color: color.text },
  dayTag: { ...type.label, color: color.textMuted },
  dayTagTraining: { color: color.accent },
  notice: {
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    gap: space.xs,
  },
  noticeText: { ...type.body, color: color.text },
  sectionLabel: { ...type.label, color: color.textMuted, flex: 1 },
  help: { ...type.meta, color: color.textMuted },
  link: { ...type.meta, color: color.accent, paddingVertical: space.sm },
  formTitle: { ...type.title, color: color.text, textAlign: 'center' },
  formSub: { ...type.meta, color: color.textMuted, textAlign: 'center', marginTop: -space.md },
  backLink: { alignSelf: 'center' },
  off: { opacity: 0.3 },
});
