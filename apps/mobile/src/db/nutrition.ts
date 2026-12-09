/**
 * El catálogo y el diario de comida guardados en el teléfono.
 *
 * Solo lectura y escritura de SQLite; la lógica (normalizar, sumar, fusionar
 * con lo pendiente) vive en `src/lib/nutrition.ts`, donde se puede probar.
 */

import type { FoodOut, PortionIO } from '@/api/types';
import { openDb, readSetting, writeSetting } from '@/db';
import { type LocalMeal, type MealSlot, normalizeName, searchWords } from '@/lib/nutrition';

export interface LocalFood {
  id: string;
  name: string;
  source: 'incap' | 'custom' | 'off';
  /** Por 100 g. */
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  portions: PortionIO[];
}

interface FoodRow {
  id: string;
  name: string;
  source: 'incap' | 'custom' | 'off';
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  portions: string;
}

interface MealRow {
  client_id: string;
  eaten_on: string;
  meal: MealSlot;
  food_id: string;
  food_name: string;
  grams: number;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

const FOODS_SINCE = 'foods_since';

const toFood = (r: FoodRow): LocalFood => ({
  id: r.id,
  name: r.name,
  source: r.source,
  kcal: r.kcal,
  proteinG: r.protein_g,
  carbsG: r.carbs_g,
  fatG: r.fat_g,
  portions: JSON.parse(r.portions) as PortionIO[],
});

// ── Catálogo ────────────────────────────────────────────────────────────────

/** Aplica una sincronización: upsert de lo que llegó, borrado de lo borrado. */
export async function applyFoods(foods: FoodOut[]): Promise<void> {
  const db = await openDb();
  await db.withTransactionAsync(async () => {
    for (const f of foods) {
      if (f.deleted) {
        await db.runAsync('DELETE FROM foods WHERE id = ?', f.id);
        continue;
      }
      await db.runAsync(
        `INSERT INTO foods (id, name, name_norm, source, kcal, protein_g, carbs_g, fat_g, portions, updated_at, source_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name, name_norm = excluded.name_norm, source = excluded.source,
           kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g,
           fat_g = excluded.fat_g, portions = excluded.portions, updated_at = excluded.updated_at,
           source_code = excluded.source_code`,
        f.id,
        f.name,
        f.nameNorm,
        f.source,
        f.kcal,
        f.proteinG,
        f.carbsG,
        f.fatG,
        JSON.stringify(f.portions),
        f.updatedAt,
        f.sourceCode ?? null,
      );
    }
  });
}

/** Un producto escaneado que ya está en la copia del catálogo, o null. */
export async function findFoodByCode(code: string): Promise<LocalFood | null> {
  const db = await openDb();
  const row = await db.getFirstAsync<FoodRow>(
    `SELECT id, name, source, kcal, protein_g, carbs_g, fat_g, portions
     FROM foods WHERE source = 'off' AND source_code = ?`,
    code,
  );
  return row ? toFood(row) : null;
}

/**
 * Lo que empieza por el término va primero; después lo que lo contiene. A
 * igualdad, los genéricos (INCAP, del gym) antes que los de marca: buscar
 * "leche" no debe enterrar la leche entera bajo cien marcas.
 */
export async function searchFoods(query: string, limit = 30): Promise<LocalFood[]> {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const db = await openDb();
  const where = words.map(() => "name_norm LIKE ? ESCAPE '\\'").join(' AND ');
  const rows = await db.getAllAsync<FoodRow>(
    `SELECT id, name, source, kcal, protein_g, carbs_g, fat_g, portions
     FROM foods
     WHERE ${where}
     ORDER BY (name_norm LIKE ? ESCAPE '\\') DESC, (source = 'off'), name_norm
     LIMIT ?`,
    ...words.map((w) => `%${w}%`),
    `${words[0]}%`,
    limit,
  );
  return rows.map(toFood);
}

export async function getFoodsSince(): Promise<string | null> {
  return readSetting(FOODS_SINCE);
}

export async function setFoodsSince(iso: string): Promise<void> {
  await writeSetting(FOODS_SINCE, iso);
}

// ── Diario ──────────────────────────────────────────────────────────────────

const toLocal = (r: MealRow): LocalMeal => ({
  clientId: r.client_id,
  eatenOn: r.eaten_on,
  meal: r.meal,
  foodId: r.food_id,
  foodName: r.food_name,
  grams: r.grams,
  kcal: r.kcal,
  proteinG: r.protein_g,
  carbsG: r.carbs_g,
  fatG: r.fat_g,
});

export async function listLocalMeals(day: string): Promise<LocalMeal[]> {
  const db = await openDb();
  const rows = await db.getAllAsync<MealRow>(
    'SELECT * FROM meal_entries WHERE eaten_on = ? ORDER BY rowid',
    day,
  );
  return rows.map(toLocal);
}

async function insertMeal(m: LocalMeal): Promise<void> {
  const db = await openDb();
  await db.runAsync(
    `INSERT INTO meal_entries (client_id, eaten_on, meal, food_id, food_name, grams, kcal, protein_g, carbs_g, fat_g)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id) DO UPDATE SET
       eaten_on = excluded.eaten_on, meal = excluded.meal, food_id = excluded.food_id,
       food_name = excluded.food_name, grams = excluded.grams, kcal = excluded.kcal,
       protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g`,
    m.clientId,
    m.eatenOn,
    m.meal,
    m.foodId,
    m.foodName,
    m.grams,
    m.kcal,
    m.proteinG,
    m.carbsG,
    m.fatG,
  );
}

export async function saveLocalMeal(m: LocalMeal): Promise<void> {
  await insertMeal(m);
}

export async function removeLocalMeal(clientId: string): Promise<void> {
  const db = await openDb();
  await db.runAsync('DELETE FROM meal_entries WHERE client_id = ?', clientId);
}

/** Reemplaza el día entero por `rows` (ya fusionado con lo pendiente). */
export async function replaceDay(day: string, rows: LocalMeal[]): Promise<void> {
  const db = await openDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM meal_entries WHERE eaten_on = ?', day);
    for (const m of rows) await insertMeal(m);
  });
}

/**
 * Lo último que comió el atleta, sin repetir: para volver a apuntarlo en dos
 * toques. Solo alimentos que siguen en el catálogo (uno borrado no se ofrece).
 */
export async function recentFoods(limit = 8): Promise<LocalFood[]> {
  const db = await openDb();
  const rows = await db.getAllAsync<FoodRow>(
    `SELECT f.id, f.name, f.source, f.kcal, f.protein_g, f.carbs_g, f.fat_g, f.portions
     FROM (SELECT food_id, MAX(rowid) AS last FROM meal_entries GROUP BY food_id) r
     JOIN foods f ON f.id = r.food_id
     ORDER BY r.last DESC
     LIMIT ?`,
    limit,
  );
  return rows.map(toFood);
}
