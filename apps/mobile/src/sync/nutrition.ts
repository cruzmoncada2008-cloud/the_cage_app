/**
 * Poner al día el catálogo y el diario del teléfono con el servidor.
 *
 * Las dos funciones fallan en silencio sin red: la pantalla ya está pintada
 * con lo local, y lo que no se pudo traer se trae la próxima vez.
 */

import { ApiError } from '@/api/client';
import { nutritionDays, syncFoods } from '@/api/endpoints';
import type { MealOut, NutritionDayOut } from '@/api/types';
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
