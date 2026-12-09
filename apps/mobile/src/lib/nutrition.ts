/**
 * Las cuentas de la comida que el teléfono hace sin red.
 *
 * Sin React ni SQLite, para poder probarlas con vitest. Las macros que cuentan
 * de verdad las calcula el servidor; estas son las que se pintan mientras la
 * comida sigue en la cola, y salen iguales porque usan los mismos valores por
 * 100 g del catálogo.
 */

import type { UnsentRow } from '@/lib/unsent';

export const MEALS = ['desayuno', 'almuerzo', 'cena', 'merienda'] as const;
export type MealSlot = (typeof MEALS)[number];

export interface Macros {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface LocalMeal extends Macros {
  clientId: string;
  /** YYYY-MM-DD, la fecha local del teléfono. */
  eatenOn: string;
  meal: MealSlot;
  foodId: string;
  foodName: string;
  grams: number;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Minúsculas, sin tildes y sin espacios de más. La misma regla que
 * `normalize_name` del servidor (`app/models/nutrition.py`): si cambia una,
 * cambia la otra, o "platano" dejará de encontrar "Plátano".
 */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/** Valores por 100 g → lo que aportan `grams` gramos. */
export function mealMacros(per100: Macros, grams: number): Macros {
  const f = grams / 100;
  return {
    kcal: round1(per100.kcal * f),
    proteinG: round1(per100.proteinG * f),
    carbsG: round1(per100.carbsG * f),
    fatG: round1(per100.fatG * f),
  };
}

export function sumMacros(items: Macros[]): Macros {
  const t = items.reduce(
    (acc, m) => ({
      kcal: acc.kcal + m.kcal,
      proteinG: acc.proteinG + m.proteinG,
      carbsG: acc.carbsG + m.carbsG,
      fatG: acc.fatG + m.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  return {
    kcal: round1(t.kcal),
    proteinG: round1(t.proteinG),
    carbsG: round1(t.carbsG),
    fatG: round1(t.fatG),
  };
}

export interface PendingMeals {
  upserts: Set<string>;
  deletes: Set<string>;
}

/** Las comidas que siguen en la cola, por `clientId`. */
export function pendingMealIds(rows: UnsentRow[]): PendingMeals {
  const out: PendingMeals = { upserts: new Set(), deletes: new Set() };
  for (const row of rows) {
    if (row.kind === 'meal_upsert') {
      const p = row.payload as { body?: { clientId?: string } };
      if (p.body?.clientId) out.upserts.add(p.body.clientId);
    } else if (row.kind === 'meal_delete') {
      const p = row.payload as { clientId?: string };
      if (p.clientId) out.deletes.add(p.clientId);
    }
  }
  return out;
}

/**
 * El día que se pinta: lo que dice el servidor, más lo que el teléfono tiene
 * y todavía no subió (esa versión gana), menos lo que el teléfono borró y
 * todavía no avisó. Una comida local que ya no está pendiente ni en el
 * servidor se descarta: el servidor es la verdad una vez que la cola pasó.
 */
export function mergeDay(
  server: LocalMeal[],
  local: LocalMeal[],
  pending: PendingMeals,
): LocalMeal[] {
  const byId = new Map<string, LocalMeal>();
  for (const m of server) byId.set(m.clientId, m);
  for (const m of local) if (pending.upserts.has(m.clientId)) byId.set(m.clientId, m);
  for (const id of pending.deletes) byId.delete(id);
  return [...byId.values()];
}

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * YYYY-MM-DD en la hora LOCAL del teléfono. No `toISOString()`: eso da la
 * fecha UTC, y en Managua (UTC−6) una cena de las 8 de la noche caería en el
 * día siguiente.
 */
export function localDay(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `day` ± `days` días, en calendario (sin horas de por medio). */
export function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return localDay(new Date(y, m - 1, d + days));
}

export interface Portion {
  label: string;
  grams: number;
}

/** Porciones → "1 taza=180; 1 unidad=50", para editarlas en un solo campo. */
export function portionsToText(portions: Portion[]): string {
  return portions.map((p) => `${p.label}=${p.grams}`).join('; ');
}

/** Lo inverso. null si algo está mal escrito: mejor avisar que guardar basura. */
export function textToPortions(text: string): Portion[] | null {
  const out: Portion[] = [];
  for (const part of text.split(';').map((s) => s.trim()).filter(Boolean)) {
    const i = part.lastIndexOf('=');
    if (i < 1) return null;
    const label = part.slice(0, i).trim();
    const grams = Number(part.slice(i + 1).trim().replace(',', '.'));
    if (!label || !(grams > 0)) return null;
    out.push({ label, grams });
  }
  return out;
}

/**
 * El día que muestra la pantalla. `null` = hoy, calculado cada vez que se
 * pregunta: si se guardara la fecha al montar, una app abierta toda la noche
 * apuntaría el desayuno en el día anterior.
 */
export function viewDay(selected: string | null, now: Date = new Date()): string {
  return selected ?? localDay(now);
}

/** Los cuatro valores por 100 g escritos a mano. null si falta o sobra algo. */
export function parsePer100(fields: Record<keyof Macros, string>): Macros | null {
  const out = {} as Macros;
  for (const key of ['kcal', 'proteinG', 'carbsG', 'fatG'] as const) {
    const raw = fields[key].trim().replace(',', '.');
    const n = Number(raw);
    if (raw === '' || !Number.isFinite(n) || n < 0) return null;
    out[key] = n;
  }
  return out;
}

/** El −/+ de gramos: pasos de `delta`, siempre en múltiplos de 5, entre 5 y 5000. */
export function stepGrams(grams: number, delta: number): number {
  const next = Math.round((grams + delta) / 5) * 5;
  return Math.min(5000, Math.max(5, next));
}

/**
 * Día, mes y año escritos por separado → YYYY-MM-DD. null si la fecha no
 * existe (31 de febrero) o falta algo: así no hay formato que equivocar.
 */
export function datePartsToIso(day: string, month: string, year: string): string | null {
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return null;
  const [d, m, y] = [Number(day), Number(month), Number(year)];
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return localDay(date);
}

export function isoToDateParts(iso: string | null): { day: string; month: string; year: string } {
  if (!iso) return { day: '', month: '', year: '' };
  const [y, m, d] = iso.split('-');
  return { day: String(Number(d)), month: String(Number(m)), year: y ?? '' };
}

/**
 * Un toque de − o + en un campo numérico escrito a mano: parte de lo que
 * diga el campo (coma o punto) o, si está vacío o no es número, del respaldo.
 * Siempre dentro de [min, max] y con un decimal.
 */
export function stepValue(
  text: string,
  dir: 1 | -1,
  step: number,
  min: number,
  max: number,
  fallback: number = min,
): string {
  const parsed = Number(text.trim().replace(',', '.'));
  const base = text.trim() !== '' && Number.isFinite(parsed) ? parsed : fallback;
  const next = Math.min(max, Math.max(min, base + dir * step));
  return String(Math.round(next * 10) / 10);
}

/** Índice de masa corporal, kg / m², con un decimal. */
export function bmi(kg: number, heightCm: number): number {
  const m = heightCm / 100;
  return Math.round((kg / (m * m)) * 10) / 10;
}

/**
 * Categoría de la OMS. Ojo: en atletas de fuerza el IMC sobrestima, porque
 * no distingue músculo de grasa; la pantalla lo dice.
 */
export function bmiLabel(value: number): string {
  if (value < 18.5) return 'Bajo peso';
  if (value < 25) return 'Peso normal';
  if (value < 30) return 'Sobrepeso';
  return 'Obesidad';
}

/** Años cumplidos el día `day` (YYYY-MM-DD) por quien nació `birth`. */
export function ageOn(birth: string, day: string = localDay()): number {
  return Number(day.slice(0, 4)) - Number(birth.slice(0, 4)) - (day.slice(5) < birth.slice(5) ? 1 : 0);
}

/** El valor de la marca `i` de una regla que empieza en `min` y avanza de a `step`. */
export function rulerValue(i: number, min: number, step: number): number {
  return Math.round((min + i * step) * 100) / 100;
}

/** La marca más cercana a `value`, dentro de [0, count − 1]. */
export function rulerIndex(value: number, min: number, step: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round((value - min) / step)));
}

/**
 * Giro de cada mitad del anillo de calorías para un avance `p` (0–1).
 *
 * El anillo son dos semicírculos, cada uno dentro de una mitad recortada: el
 * arco pintado de cada uno cubre [r − 45°, r + 135°] (bordes superior y
 * derecho). La mitad derecha deja ver [0°, 180°] y la izquierda [180°, 360°],
 * así que girando cada uno hasta que su arco termine en θ se ve justo [0, θ].
 */
export function ringRotations(p: number): { right: number; left: number } {
  'worklet';
  const theta = Math.min(1, Math.max(0, p)) * 360;
  return { right: Math.min(theta, 180) - 135, left: Math.max(theta, 180) - 135 };
}

/**
 * La misma comida con otros gramos. Las macros son lineales, así que se
 * escalan desde las que ya tiene (no hace falta volver al catálogo). El
 * servidor las recalcula igual desde el alimento al recibirla.
 */
export function rescaleMeal(m: LocalMeal, grams: number): LocalMeal {
  const per100 = {
    kcal: (m.kcal / m.grams) * 100,
    proteinG: (m.proteinG / m.grams) * 100,
    carbsG: (m.carbsG / m.grams) * 100,
    fatG: (m.fatG / m.grams) * 100,
  };
  return { ...m, grams, ...mealMacros(per100, grams) };
}

/** Una comida nueva (otro `clientId`) igual a `m`, en otro día y momento. */
export function copyMeal(m: LocalMeal, eatenOn: string, meal: MealSlot, clientId: string): LocalMeal {
  return { ...m, clientId, eatenOn, meal };
}

// ── Agua, actividades y ayuno ───────────────────────────────────────────────

export type TrackEntity = 'water' | 'activity' | 'fasting';

/** Lo que va en la cola para agua, actividades y ayuno (tipo `nutri`). */
export interface NutriPayload {
  entity: TrackEntity;
  method: 'POST' | 'DELETE';
  path: string;
  clientId: string;
  body?: unknown;
  /** Solo para pintar mientras sigue en la cola (no se manda). */
  view?: unknown;
}

export interface PendingTracking<T> {
  upserts: T[];
  deletes: Set<string>;
}

/**
 * Lo que sigue en la cola de un tipo. El último envío de cada `clientId`
 * gana; lo que trae `view` se suma a lo que se pinta.
 */
export function pendingTracking<T extends { clientId: string }>(
  rows: UnsentRow[],
  entity: TrackEntity,
): PendingTracking<T> {
  const upserts = new Map<string, T>();
  const deletes = new Set<string>();
  for (const row of rows) {
    if (row.kind !== 'nutri') continue;
    const p = row.payload as NutriPayload;
    if (p.entity !== entity) continue;
    if (p.method === 'DELETE') {
      upserts.delete(p.clientId);
      deletes.add(p.clientId);
    } else {
      deletes.delete(p.clientId);
      upserts.set(p.clientId, { ...(p.body as T), ...(p.view as object | undefined) });
    }
  }
  return { upserts: [...upserts.values()], deletes };
}

/** Lo del servidor más lo pendiente de ese día, menos lo borrado sin avisar. */
export function mergeEntries<T extends { clientId: string; day: string }>(
  server: T[],
  pending: PendingTracking<T>,
  day: string,
): T[] {
  const byId = new Map<string, T>();
  for (const e of server) byId.set(e.clientId, e);
  for (const e of pending.upserts) if (e.day === day) byId.set(e.clientId, e);
  for (const id of pending.deletes) byId.delete(id);
  return [...byId.values()];
}

/** Cuánto lleva un ayuno. Nunca negativo (un reloj atrasado no da "-3 min"). */
export function fastElapsed(
  startedAt: string,
  now: Date = new Date(),
): { hours: number; minutes: number; ms: number } {
  const ms = Math.max(0, now.getTime() - new Date(startedAt).getTime());
  const totalMin = Math.floor(ms / 60_000);
  return { hours: Math.floor(totalMin / 60), minutes: totalMin % 60, ms };
}

/**
 * Los valores por 100 g de un plato: lo que suman sus ingredientes repartido
 * entre lo que pesa ya hecho (el arroz cocido pesa el triple que crudo). Sin
 * peso cocido, la suma de los ingredientes. Es la vista previa: el que se
 * guarda lo calcula el servidor con la misma cuenta.
 */
export function recipePer100(
  items: { food: Macros; grams: number }[],
  cookedWeightG: number | null,
): Macros | null {
  const total = items.reduce((s, i) => s + i.grams, 0);
  const weight = cookedWeightG ?? total;
  if (items.length === 0 || weight <= 0) return null;
  const sum = sumMacros(items.map((i) => mealMacros(i.food, i.grams)));
  const per100 = (v: number) => Math.round((v / weight) * 1000) / 10;
  return {
    kcal: per100(sum.kcal),
    proteinG: per100(sum.proteinG),
    carbsG: per100(sum.carbsG),
    fatG: per100(sum.fatG),
  };
}

interface CsvDay {
  day: string;
  trainingDay: boolean;
  targets: Macros | null;
  totals: Macros;
  waterMl: number;
  activityKcal: number;
  micros: { fiberG: number; sodiumMg: number };
}

/** Un resumen por día para abrir en una hoja de cálculo. Sin comas en los valores. */
export function daysToCsv(days: CsvDay[]): string {
  const head =
    'fecha,tipo,kcal,proteina_g,carbos_g,grasa_g,meta_kcal,meta_proteina_g,agua_ml,actividades_kcal,fibra_g,sodio_mg';
  const rows = days.map((d) =>
    [
      d.day,
      d.trainingDay ? 'entreno' : 'descanso',
      d.totals.kcal,
      d.totals.proteinG,
      d.totals.carbsG,
      d.totals.fatG,
      d.targets?.kcal ?? '',
      d.targets?.proteinG ?? '',
      d.waterMl,
      d.activityKcal,
      d.micros.fiberG,
      d.micros.sodiumMg,
    ].join(','),
  );
  return [head, ...rows].join('\n');
}

/**
 * Un código de barras de producto (EAN-8, UPC-A, EAN-13 o GTIN-14) con su
 * dígito de control correcto. La cámara a veces lee un dígito mal: así no se
 * busca un producto equivocado.
 */
export function isValidBarcode(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop() as number;
  // Desde la derecha (sin el de control), los pesos alternan 3, 1, 3, 1…
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Minutos de caminata para unos pasos: ~100 pasos por minuto a paso normal. */
export function stepsToWalkMinutes(steps: number): number {
  return Math.min(600, Math.round(steps / 100));
}

/**
 * Un código que pone el supermercado (prefijos GS1 20–29 y UPC-A que empieza
 * por 2): productos pesados o empacados en la tienda, como carne o queso.
 * Ninguna base de datos los tiene; no vale la pena preguntar.
 */
export function isStoreCode(code: string): boolean {
  if (code.length === 13) return /^(2|02)/.test(code);
  return code.startsWith('2');
}

/** Plural de una palabra en español: taza→tazas, unidad→unidades, camarón→camarones. */
function pluralWord(w: string): string {
  if (/ón$/.test(w)) return `${w.slice(0, -2)}ones`;
  if (/[aeiouáéó]$/i.test(w)) return `${w}s`;
  if (/z$/.test(w)) return `${w.slice(0, -1)}ces`;
  if (/c$/.test(w)) return `${w}s`; // bistec → bistecs
  return `${w}es`;
}

/**
 * Cuántas porciones son unos gramos, como se dice: "3 rebanadas". Se pluraliza
 * lo que va antes de "de" o de un paréntesis ("2 bistecs de hígado", "2
 * paquetes (250 g)"). null si no es una cantidad redonda (de media en media).
 */
export function portionCount(label: string, portionGrams: number, grams: number): string | null {
  if (portionGrams <= 0) return null;
  const n = Math.round((grams / portionGrams) * 2) / 2;
  if (n <= 0 || Math.abs(n * portionGrams - grams) > 0.5) return null;
  if (n === 1) return label;
  if (!label.startsWith('1 ')) return `${n} × ${label}`;
  const rest = label.slice(2);
  const cut = rest.search(/ de | \(/);
  const head = cut === -1 ? rest : rest.slice(0, cut);
  const tail = cut === -1 ? '' : rest.slice(cut);
  return `${n} ${head.split(' ').map(pluralWord).join(' ')}${tail}`;
}

const FILLER = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'con', 'y', 'en', 'a']);

/**
 * Las palabras de una búsqueda, normalizadas y listas para `LIKE`: cada una
 * tiene que aparecer en el nombre, en cualquier orden ("pechuga pavo cinta"
 * encuentra "Jamón de Pechuga de Pavo (Cinta Azul)"). Sin las de relleno.
 */
export function searchWords(query: string): string[] {
  const all = normalizeName(query).split(/\s+/).filter(Boolean);
  const words = all.filter((w) => !FILLER.has(w));
  return (words.length > 0 ? words : all).slice(0, 6).map((w) => w.replace(/[\\%_]/g, (c) => `\\${c}`));
}
