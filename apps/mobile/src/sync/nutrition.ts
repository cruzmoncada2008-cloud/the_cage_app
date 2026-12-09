/**
 * Poner al día el catálogo y el diario del teléfono con el servidor.
 *
 * Las dos funciones fallan en silencio sin red: la pantalla ya está pintada
 * con lo local, y lo que no se pudo traer se trae la próxima vez.
 */

import { ApiError } from '@/api/client';
import { activityCatalog, listFasting, nutritionDays, syncFoods } from '@/api/endpoints';
import { readSetting, writeSetting } from '@/db';
import type { ActivityCatalogOut, FastingIO, MealOut, NutritionDayOut } from '@/api/types';
import {
  applyFoods,
  getFoodsSince,
  listLocalMeals,
  replaceDay,
  setFoodsSince,
} from '@/db/nutrition';
import { type LocalMeal, mergeDay, pendingMealIds } from '@/lib/nutrition';
import { unsentRows } from '@/sync/queue';

const offline = (e: unknown): boolean => e instanceof ApiError && e.offline;

/** La primera vez trae el catálogo entero; después, solo lo que cambió. */
export async function refreshFoods(): Promise<void> {
  try {
    const { foods, serverTime } = await syncFoods(await getFoodsSince());
    await applyFoods(foods);
    await setFoodsSince(serverTime);
  } catch (e) {
    if (!offline(e)) throw e;
  }
}

const toLocal = (m: MealOut): LocalMeal => ({ ...m });

/**
 * Trae los días del servidor y los guarda en el teléfono, sin pisar lo que
 * sigue en la cola. Devuelve los días (con metas y si fue entreno), o null
 * sin red.
 */
export async function refreshDays(
  athleteId: string,
  from: string,
  to: string,
): Promise<NutritionDayOut[] | null> {
  let days: NutritionDayOut[];
  try {
    days = await nutritionDays(athleteId, from, to);
  } catch (e) {
    if (offline(e)) return null;
    throw e;
  }
  const pending = pendingMealIds(await unsentRows());
  for (const d of days) {
    const local = await listLocalMeals(d.day);
    await replaceDay(d.day, mergeDay(d.meals.map(toLocal), local, pending));
  }
  return days;
}

// ── Actividades y ayuno ─────────────────────────────────────────────────────

const CATALOG = 'activity_catalog';
const FAST = 'fast_current';

/** El catálogo de actividades: con señal, el fresco; sin señal, el guardado. */
export async function activityCatalogCached(): Promise<ActivityCatalogOut[]> {
  try {
    const fresh = await activityCatalog();
    await writeSetting(CATALOG, JSON.stringify(fresh));
    return fresh;
  } catch (e) {
    if (!offline(e)) throw e;
    const saved = await readSetting(CATALOG);
    return saved ? (JSON.parse(saved) as ActivityCatalogOut[]) : [];
  }
}

/**
 * El ayuno en curso. El teléfono es la verdad (se empieza y se termina sin
 * señal); si no sabe de ninguno, le pregunta al servidor por si se empezó en
 * otro teléfono.
 */
export async function currentFast(athleteId: string): Promise<FastingIO | null> {
  const saved = await readSetting(FAST);
  if (saved) return JSON.parse(saved) as FastingIO;
  try {
    const open = (await listFasting(athleteId)).find((f) => f.endedAt === null) ?? null;
    if (open) await writeSetting(FAST, JSON.stringify(open));
    return open;
  } catch (e) {
    if (!offline(e)) throw e;
    return null;
  }
}

export async function saveCurrentFast(f: FastingIO | null): Promise<void> {
  await writeSetting(FAST, f ? JSON.stringify(f) : '');
}
