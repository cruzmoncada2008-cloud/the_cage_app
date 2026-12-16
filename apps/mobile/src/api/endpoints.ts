/**
 * Las llamadas concretas a la API, tipadas.
 *
 * Una función por endpoint, sin lógica. Así las pantallas no construyen rutas
 * a mano y un cambio de ruta se arregla en un solo sitio.
 */

import { request } from '@/api/client';
import { clearTokens, getTokens, saveTokens, saveUser } from '@/api/session';
import type {
  ActivityCatalogOut,
  AthleteCardOut,
  AthleteSummaryOut,
  BodyIn,
  BodyOut,
  CoachOverviewOut,
  CurrentSessionOut,
  ExerciseCatalogOut,
  ExerciseVariantIn,
  FastingIO,
  FeedbackIn,
  FoodIn,
  FoodOut,
  FoodsSyncOut,
  HistoryEntryOut,
  MealIn,
  MealOut,
  MesocycleIn,
  MesocycleOut,
  MesocycleSummaryOut,
  NutritionDayOut,
  NutritionPlanIn,
  NutritionPlanOut,
  OffProductOut,
  OneRepMaxIn,
  OneRepMaxOut,
  ProgressOut,
  PlanGridOut,
  PrescriptionIn,
  PrescriptionOut,
  RecipeIn,
  SessionOut,
  SetLogIn,
  SyncResult,
  TrendWeekOut,
  TokenPair,
  UserOut,
  WeightIn,
  WeightOut,
  WidgetTokenOut,
} from '@/api/types';

// ── Autenticación ───────────────────────────────────────────────────────────

export async function login(email: string, password: string): Promise<UserOut> {
  const pair = await request<TokenPair>('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
  });
  await saveTokens(pair);

  const user = await request<UserOut>('/auth/me');
  await saveUser(user);
  return user;
}

export async function logout(): Promise<void> {
  const tokens = await getTokens();
  if (tokens !== null) {
    try {
      await request<void>('/auth/logout', {
        method: 'POST',
        body: { refreshToken: tokens.refreshToken },
      });
    } catch {
      // Sin cobertura no se puede revocar en el servidor. Se cierra igual en
      // local: lo contrario sería dejar al usuario atrapado en su cuenta.
    }
  }
  await clearTokens();
}

export async function me(): Promise<UserOut> {
  return request<UserOut>('/auth/me');
}

/**
 * Cambia la contraseña. Es lo ÚNICO que la API permite con una provisional.
 *
 * El servidor revoca las demás sesiones al hacerlo, así que después hay que
 * volver a entrar: si alguien se hizo con la provisional, cambiarla tiene que
 * echarlo, no convivir con él.
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<UserOut> {
  return request<UserOut>('/auth/change-password', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
}

// ── Catálogo ────────────────────────────────────────────────────────────────

export async function listExercises(): Promise<ExerciseCatalogOut[]> {
  return request<ExerciseCatalogOut[]>('/exercises');
}

/** Solo coach. Se manda entero: null (o curva 1) = como la competición. */
export async function setExerciseVariant(
  exerciseId: string,
  body: ExerciseVariantIn,
): Promise<ExerciseCatalogOut> {
  return request<ExerciseCatalogOut>(`/exercises/${exerciseId}/variant`, {
    method: 'PUT',
    body,
  });
}

// ── Mesociclos ──────────────────────────────────────────────────────────────

export async function getMesocycle(id: string): Promise<MesocycleOut> {
  return request<MesocycleOut>(`/mesocycles/${id}`);
}

export async function listMesocycles(
  athleteId?: string,
): Promise<MesocycleSummaryOut[]> {
  const query = athleteId === undefined ? '' : `?athleteId=${athleteId}`;
  return request<MesocycleSummaryOut[]>(`/mesocycles${query}`);
}

export async function createMesocycle(body: MesocycleIn): Promise<MesocycleOut> {
  return request<MesocycleOut>('/mesocycles', { method: 'POST', body });
}

export async function planGrid(mesocycleId: string): Promise<PlanGridOut> {
  return request<PlanGridOut>(`/mesocycles/${mesocycleId}/plan`);
}

/**
 * Fija (o libera) lo que manda el coach.
 *
 * Sin `weekNumber` toca la prescripción base, que vale para todo el bloque.
 * Con `weekNumber` toca solo esa semana. Un campo en null devuelve ese aspecto
 * al motor.
 */
export async function setPrescription(
  mesocycleId: string,
  exerciseId: string,
  body: PrescriptionIn,
): Promise<PrescriptionOut> {
  return request<PrescriptionOut>(
    `/mesocycles/${mesocycleId}/exercises/${exerciseId}/prescription`,
    { method: 'PUT', body },
  );
}

/** Nota fija del coach para un ejercicio del bloque. Vacía la borra. */
export async function setExerciseNote(
  mesocycleId: string,
  exerciseId: string,
  note: string,
): Promise<void> {
  return request<void>(`/mesocycles/${mesocycleId}/exercises/${exerciseId}/note`, {
    method: 'PUT',
    body: { note },
  });
}

// ── Sesiones ────────────────────────────────────────────────────────────────

/**
 * El coach genera la sesión de un día de su atleta. El título sale solo: el
 * nombre del día si lo tiene, "Día N" si no.
 */
export async function createSession(
  mesocycleId: string,
  weekNumber: number,
  dayNumber: number,
): Promise<SessionOut> {
  return request<SessionOut>(`/mesocycles/${mesocycleId}/sessions`, {
    method: 'POST',
    body: { weekNumber, dayNumber },
  });
}

/**
 * El atleta abre SU día. No manda semana ni día: los calcula el servidor, para
 * que el atleta no elija qué entrenar. Si ya tiene una abierta, devuelve esa.
 */
export async function openNextSession(): Promise<SessionOut> {
  return request<SessionOut>('/sessions/next', { method: 'POST' });
}

/**
 * La sesión abierta del atleta y, si no hay ninguna, qué día le toca abrir.
 *
 * `session: null` y no un error: "hoy no hay nada abierto" es una respuesta
 * normal del producto.
 */
export async function currentSession(
  athleteId?: string,
): Promise<CurrentSessionOut> {
  const query = athleteId === undefined ? '' : `?athleteId=${athleteId}`;
  return request<CurrentSessionOut>(`/sessions/current${query}`);
}

export async function pushSets(
  sessionId: string,
  sets: SetLogIn[],
): Promise<SyncResult> {
  return request<SyncResult>(`/sessions/${sessionId}/sets`, {
    method: 'POST',
    body: { sets },
  });
}

export async function pushFeedback(
  sessionId: string,
  body: FeedbackIn,
): Promise<void> {
  return request<void>(`/sessions/${sessionId}/feedback`, {
    method: 'POST',
    body,
  });
}

/** Las veces anteriores que el atleta hizo este ejercicio, la más reciente primero. */
export async function exerciseHistory(
  sessionId: string,
  sessionExerciseId: string,
): Promise<HistoryEntryOut[]> {
  return request<HistoryEntryOut[]>(
    `/sessions/${sessionId}/exercises/${sessionExerciseId}/history`,
  );
}

export async function completeSession(sessionId: string): Promise<SessionOut> {
  return request<SessionOut>(`/sessions/${sessionId}/complete`, {
    method: 'POST',
  });
}

// ── Progreso ────────────────────────────────────────────────────────────────

/** Fuerza, volumen y series por músculo. Lo leen el atleta y su coach. */
export async function getProgress(athleteId: string): Promise<ProgressOut> {
  return request<ProgressOut>(`/athletes/${athleteId}/progress`);
}

// ── Marcas de fuerza (1RM) ──────────────────────────────────────────────────

/** Vigentes por defecto; con `onlyCurrent: false` sale el historial completo. */
export async function listRecords(
  athleteId: string,
  onlyCurrent = true,
): Promise<OneRepMaxOut[]> {
  const query = onlyCurrent ? '' : '?onlyCurrent=false';
  return request<OneRepMaxOut[]>(`/athletes/${athleteId}/records${query}`);
}

export async function createRecord(
  athleteId: string,
  body: OneRepMaxIn,
): Promise<OneRepMaxOut> {
  return request<OneRepMaxOut>(`/athletes/${athleteId}/records`, {
    method: 'POST',
    body,
  });
}

export async function deleteRecord(athleteId: string, recordId: string): Promise<void> {
  return request<void>(`/athletes/${athleteId}/records/${recordId}`, {
    method: 'DELETE',
  });
}

// ── Panel del coach ─────────────────────────────────────────────────────────

export async function listAthletes(): Promise<UserOut[]> {
  return request<UserOut[]>('/coach/athletes');
}

export async function coachOverview(): Promise<CoachOverviewOut> {
  return request<CoachOverviewOut>('/coach/overview');
}

export async function athleteCards(): Promise<AthleteCardOut[]> {
  return request<AthleteCardOut[]>('/coach/athletes/summaries');
}

export async function athleteSummary(
  athleteId: string,
): Promise<AthleteSummaryOut> {
  return request<AthleteSummaryOut>(`/coach/athletes/${athleteId}/summary`);
}

// ── Nutrición ───────────────────────────────────────────────────────────────

export async function getBody(athleteId: string): Promise<BodyOut | null> {
  return request<BodyOut | null>(`/athletes/${athleteId}/body`);
}

export async function putBody(athleteId: string, body: BodyIn): Promise<BodyOut> {
  return request<BodyOut>(`/athletes/${athleteId}/body`, { method: 'PUT', body });
}

export async function postWeight(athleteId: string, body: WeightIn): Promise<WeightOut> {
  return request<WeightOut>(`/athletes/${athleteId}/weights`, { method: 'POST', body });
}

export async function listWeights(athleteId: string, limit = 30): Promise<WeightOut[]> {
  return request<WeightOut[]>(`/athletes/${athleteId}/weights?limit=${limit}`);
}

export async function getNutritionPlan(athleteId: string): Promise<NutritionPlanOut> {
  return request<NutritionPlanOut>(`/athletes/${athleteId}/nutrition-plan`);
}

export async function putNutritionPlan(
  athleteId: string,
  body: NutritionPlanIn,
): Promise<NutritionPlanOut> {
  return request<NutritionPlanOut>(`/athletes/${athleteId}/nutrition-plan`, {
    method: 'PUT',
    body,
  });
}

/** Días YYYY-MM-DD, ambos incluidos, 31 como máximo. */
export async function nutritionDays(
  athleteId: string,
  from: string,
  to: string,
): Promise<NutritionDayOut[]> {
  return request<NutritionDayOut[]>(`/athletes/${athleteId}/nutrition/days?from=${from}&to=${to}`);
}

export async function pushMeal(athleteId: string, body: MealIn): Promise<MealOut> {
  return request<MealOut>(`/athletes/${athleteId}/meals`, { method: 'POST', body });
}

export async function deleteMeal(athleteId: string, clientId: string): Promise<void> {
  return request<void>(`/athletes/${athleteId}/meals/${clientId}`, { method: 'DELETE' });
}

/** Sin `since`, el catálogo entero; con `since`, lo que cambió (borrados incluidos). */
export async function syncFoods(since: string | null): Promise<FoodsSyncOut> {
  const query = since === null ? '' : `?since=${encodeURIComponent(since)}`;
  return request<FoodsSyncOut>(`/foods${query}`);
}

export async function createFood(body: FoodIn): Promise<FoodOut> {
  return request<FoodOut>('/foods', { method: 'POST', body });
}

export async function updateFood(foodId: string, body: FoodIn): Promise<FoodOut> {
  return request<FoodOut>(`/foods/${foodId}`, { method: 'PUT', body });
}

export async function deleteFood(foodId: string): Promise<void> {
  return request<void>(`/foods/${foodId}`, { method: 'DELETE' });
}

export async function activityCatalog(): Promise<ActivityCatalogOut[]> {
  return request<ActivityCatalogOut[]>('/activities');
}

export async function listFasting(athleteId: string): Promise<FastingIO[]> {
  return request<FastingIO[]>(`/athletes/${athleteId}/fasting`);
}

export async function nutritionTrend(
  athleteId: string,
  to: string,
  weeks = 8,
): Promise<TrendWeekOut[]> {
  return request<TrendWeekOut[]>(`/athletes/${athleteId}/nutrition/trend?to=${to}&weeks=${weeks}`);
}

/** Necesita señal: a Open Food Facts lo consulta el servidor. */
export async function searchOff(q: string): Promise<OffProductOut[]> {
  return request<OffProductOut[]>(`/foods/off?q=${encodeURIComponent(q)}`);
}

export async function importOff(code: string): Promise<FoodOut> {
  return request<FoodOut>(`/foods/off/${encodeURIComponent(code)}`, { method: 'POST' });
}

export async function createRecipe(body: RecipeIn): Promise<FoodOut> {
  return request<FoodOut>('/foods/recipe', { method: 'POST', body });
}

// ── Widgets del celular ──────────────────────────────────────────────────────

/** Token de solo lectura para `GET /widget`. Generar otro invalida el anterior. */
export async function createWidgetToken(): Promise<WidgetTokenOut> {
  return request<WidgetTokenOut>('/widget/token', { method: 'POST' });
}

/** Apaga el token de los widgets en el servidor. */
export async function revokeWidgetToken(): Promise<void> {
  return request<void>('/widget/token', { method: 'DELETE' });
}
