/**
 * Contrato con el servidor.
 *
 * Espejo de `services/api/app/api/dto.py`. Los nombres van en camelCase porque
 * es lo que el servidor emite: los modelos de Pydantic llevan un
 * `alias_generator`, así que no hay capa de traducción en ninguno de los dos
 * lados.
 *
 * Si cambias algo aquí, cambia también el DTO de Python. No hay nada que lo
 * compruebe automáticamente todavía —eso sería un generador de tipos desde el
 * OpenAPI, y está fuera del alcance de la Fase 3.
 */

import type { Technique } from '@/lib/technique';
import type {
  Aggressiveness,
  Exercise,
  Feedback,
  MuscleGroup,
} from '@cage/engine';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  /** ISO 8601. Caducidad del access token. */
  expiresAt: string;
}

export type Role = 'admin' | 'coach' | 'athlete';

export interface UserOut {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  /** True mientras arrastre la contraseña provisional que le dio el admin. */
  mustChangePassword: boolean;
  /** Último día pagado (ISO). null para coach y admin, que no caducan. */
  accessEndsOn: string | null;
  /** Días que quedan, incluido hoy. null si el rol no caduca. */
  daysLeft: number | null;
  /** True cuando toca enseñarle el aviso de renovación. */
  renewalWarning: boolean;
}

export interface ExerciseCatalogOut {
  id: string;
  name: string;
  muscle: MuscleGroup;
  equipment: string;
  repLo: number;
  repHi: number;
  targetRir: number;
  loadIncrementKg: number;
  /** Curva de reps del 1RM estimado: 1 = la de competición. */
  repCurve: number;
  /** Movimiento de competición del que es variante. */
  variantOfId: string | null;
  /** 1RM de la variante / 1RM de competición (0.95 = un 95 %). */
  variantRatio: number | null;
}

/** Cómo se comporta un básico frente a su movimiento de competición. */
export interface ExerciseVariantIn {
  repCurve: number;
  variantOfId: string | null;
  variantRatio: number | null;
}

/**
 * Back-offs detrás del top set. Solo básicos. Carga fija en kg O en % del
 * 1RM; todo null = sin back-off.
 */
export interface BackoffIn {
  backoffSets: number | null;
  backoffReps: number | null;
  backoffLoadKg: number | null;
  backoffLoadPercent: number | null;
}

/** Técnica del último set. Opcional: todo null = sin técnica. */
export interface TechniqueIn {
  technique: Technique | null;
  techniqueRounds: number | null;
  techniqueAmount: number | null;
}

export interface PrescriptionIn extends BackoffIn, TechniqueIn {
  /** null = para todo el bloque. N = solo para esa semana. */
  weekNumber: number | null;
  sets: number | null;
  loadKg: number | null;
  /** Porcentaje del 1RM vigente. Mutuamente excluyente con `loadKg`. */
  loadPercent: number | null;
  repLo: number | null;
  repHi: number | null;
  targetRir: number | null;
  restSeconds: number;
  /** `[lo, hi]` de cada serie ("2x6 + 1x8"). null = hereda; [] = sin esquema. */
  setReps?: [number, number][] | null;
}

export interface PrescriptionOut {
  mesocycleExerciseId: string;
  weekNumber: number | null;
  sets: number | null;
  loadKg: number | null;
  loadPercent: number | null;
  repLo: number | null;
  repHi: number | null;
  targetRir: number | null;
  restSeconds: number;
  setReps?: [number, number][] | null;
  /** La marca usada para resolver el porcentaje, o null si no aplica. */
  oneRmKg: number | null;
  /** True si hay `loadPercent` pero el atleta no tiene marca todavía. */
  needsOneRm: boolean;
}

/** El nombre que el coach le puso a un día ("Empuje"). Sin nombre no hay fila. */
export interface MesocycleDayOut {
  dayNumber: number;
  name: string;
}

export interface MesocycleExerciseOut {
  id: string;
  /** Día de la semana al que pertenece, de 1 a `daysPerWeek`. */
  dayNumber: number;
  /** Orden dentro de su día. */
  position: number;
  name: string;
  muscle: string;
  equipment: string;
  repLo: number;
  repHi: number;
  targetRir: number;
  loadIncrementKg: number;
  /**
   * Punto de partida de la semana 1. Con esto la app proyecta el mesociclo.
   * null cuando todavía no hay ningún peso: el accesorio se dejó libre.
   */
  startingLoadKg: number | null;
  startingReps: number;
  startingSets: number;
  prescription: PrescriptionOut | null;
}

export type TrainingGoal = 'fuerza' | 'hipertrofia' | 'hibrido';

export interface MesocycleSummaryOut {
  id: string;
  athleteId: string;
  athleteName: string;
  name: string;
  totalWeeks: number;
  currentWeekIndex: number;
  aggressiveness: Aggressiveness;
  goal: TrainingGoal;
  status: 'draft' | 'active' | 'completed' | 'archived';
  exerciseCount: number;
  daysPerWeek: number;
  days: MesocycleDayOut[];
}

/** Una fila del paso 4 opcional: la carga de UNA semana de UN ejercicio. */
export interface WeekLoadIn extends BackoffIn {
  weekNumber: number;
  loadKg: number | null;
  loadPercent: number | null;
  sets: number | null;
  repLo: number | null;
  repHi: number | null;
  targetRir: number | null;
}

/** Lo que el coach manda al crear un mesociclo. */
export interface MesocycleExerciseIn {
  catalogId: string;
  /** Día de la semana al que va (1..daysPerWeek). */
  dayNumber: number;
  repLo: number;
  repHi: number;
  targetRir: number;
  loadIncrementKg: number;
  /** null = sin arranque todavía; el atleta registra lo primero que levante. */
  startingLoadKg: number | null;
  startingReps: number;
  startingSets: number;
  /** Carga semana a semana. Para un BÁSICO, el servidor exige que cubra
   *  todas las semanas del bloque (kg o %). */
  weeks: WeekLoadIn[];
}

export interface MesocycleIn {
  athleteId: string;
  name: string;
  totalWeeks: number;
  aggressiveness: Aggressiveness;
  goal: TrainingGoal;
  daysPerWeek: number;
  /** Solo los días que tienen nombre. */
  days: MesocycleDayOut[];
  exercises: MesocycleExerciseIn[];
}

export interface MesocycleOut {
  id: string;
  athleteId: string;
  coachId: string;
  name: string;
  totalWeeks: number;
  currentWeekIndex: number;
  aggressiveness: Aggressiveness;
  goal: TrainingGoal;
  status: 'draft' | 'active' | 'completed' | 'archived';
  daysPerWeek: number;
  /** La última semana es el deload. false en los bloques de un programa por fases. */
  finalDeload: boolean;
  /** Semana de deload a mitad de bloque (1-based). null = ninguna. */
  deloadWeek?: number | null;
  days: MesocycleDayOut[];
  exercises: MesocycleExerciseOut[];
}

export interface PlannedSetOut {
  index: number;
  /** null cuando el ejercicio no tiene ningún peso todavía: se registra el propio. */
  targetWeightKg: number | null;
  targetReps: number | null;
  why: string;
  loggedWeightKg: number | null;
  loggedReps: string | null;
  loggedRpe: string | null;
  done: boolean;
  /** True en las series que van detrás del top set. */
  backoff: boolean;
  /** Las partes después de la primera en un set con técnica: "4+3". */
  loggedSubSets?: string | null;
  /** El peso escrito como texto ("banda verde"), con `loggedWeightKg` en null. */
  loggedLoadNote?: string | null;
  /** Por qué no se hizo. Un set saltado va con `done` en false. */
  skipReason?: string | null;
  /** ISO 8601: cuándo lo marcó el atleta. */
  loggedAt?: string | null;
  /** Rango de ESTA serie si el coach pautó reps distintas por serie. */
  repLo?: number | null;
  repHi?: number | null;
}

export interface SessionExerciseOut {
  id: string;
  position: number;
  name: string;
  muscle: string;
  /**
   * Opcionales solo para la sesión guardada en el teléfono antes de que el
   * servidor los mandara: hasta el siguiente refresco llega sin ellos.
   */
  equipment?: string;
  /** RIR de ESTA semana: lo del coach, el del ejercicio o el del deload. */
  targetRir?: number;
  /** Nota fija del coach para el ejercicio. */
  note?: string | null;
  /** Técnica del ÚLTIMO set, congelada. null = sin técnica. */
  technique?: Technique | null;
  techniqueRounds?: number | null;
  techniqueAmount?: number | null;
  /** null en la primera sesión de un ejercicio sin arranque todavía. */
  plannedLoadKg: number | null;
  /**
   * Rango de reps de ESTA semana. Solo llega sin peso (`plannedLoadKg` null),
   * cuando las series no traen `targetReps`.
   */
  repLo?: number | null;
  repHi?: number | null;
  /** Con back-off, solo los top sets. */
  plannedSets: number;
  backoffSets: number | null;
  backoffReps: number | null;
  backoffLoadKg: number | null;
  restSeconds: number;
  policyVersion: string;
  why: string;
  sets: PlannedSetOut[];
  /**
   * El ejercicio tal como lo entiende el motor, con lo que hizo la vez
   * anterior.
   *
   * Viaja para que la app pueda enseñar el EFECTO del feedback antes de
   * enviarlo, al instante y sin cobertura. Lo que se persiste sale del
   * servidor igual que siempre.
   *
   * null junto con `plannedLoadKg` null: sin ningún peso previo no hay
   * preview local que calcular.
   */
  exercise: Exercise | null;
}

export interface SessionOut {
  id: string;
  mesocycleId: string;
  weekNumber: number;
  dayNumber: number;
  dayLabel: string;
  isDeload: boolean;
  startedAt: string | null;
  completedAt: string | null;
  exercises: SessionExerciseOut[];
}

/** Lo que le toca entrenar al atleta. Lo calcula el servidor, nunca la app. */
export interface NextUpOut {
  weekNumber: number;
  dayNumber: number;
  /** null si el coach no le puso nombre al día: se pinta "Día N". */
  dayName: string | null;
}

/** La sesión abierta y, si no hay ninguna, cuál toca abrir. */
export interface CurrentSessionOut {
  session: SessionOut | null;
  next: NextUpOut | null;
  /** Tiene bloque y ya hizo todos sus días (`next` null por eso, no por no tener bloque). */
  finished: boolean;
}

/** Lo que sube el teléfono. `clientId` es la clave de idempotencia. */
export interface SetLogIn {
  clientId: string;
  sessionExerciseId: string;
  index: number;
  weightKg: number | null;
  reps: string | null;
  rpe: string | null;
  subSets: string | null;
  /** El peso escrito como texto ("banda verde"). Va con `weightKg` en null. */
  loadNote?: string | null;
  done: boolean;
  /** ISO 8601. Cuándo lo marcó el atleta, no cuándo llegó al servidor. */
  loggedAt: string | null;
  /** El set no se hizo, y por qué. Nunca junto con `done`. */
  skipReason?: string | null;
}

export interface SyncResult {
  accepted: number;
  /** clientId que ya existían y se actualizaron en vez de duplicarse. */
  updated: string[];
}

export interface FeedbackIn {
  sessionExerciseId: string;
  feedback: Feedback;
}

// ── Panel del coach ─────────────────────────────────────────────────────────

export type AlertKind =
  | 'rir_al_limite'
  | 'dolor_articular'
  | 'e1rm_estancado'
  | 'adherencia_baja'
  | 'meso_terminando';

export interface AlertOut {
  kind: AlertKind;
  severity: 'info' | 'warning';
  subject: string;
  text: string;
  suggestion: string;
}

export type SessionStatus = 'Completa' | 'Parcial' | 'Perdida' | 'Pendiente';

export interface SessionSummaryOut {
  id: string;
  weekNumber: number;
  dayLabel: string;
  isDeload: boolean;
  completedAt: string | null;
  status: SessionStatus;
  setsDone: number;
  tonnageKg: number;
}

export interface AthleteSummaryOut {
  athlete: UserOut;
  mesocycleId: string | null;
  mesocycleName: string | null;
  currentWeek: number | null;
  totalWeeks: number | null;
  /** La última semana del bloque es el deload. */
  finalDeload: boolean;
  /** Semana de deload a mitad de bloque (1-based). null = ninguna. */
  deloadWeek?: number | null;

  progress: number;
  adherence: number | null;
  alerts: AlertOut[];
  sessions: SessionSummaryOut[];
}

export interface AthleteCardOut {
  athlete: UserOut;
  mesocycleId: string | null;
  mesocycleName: string | null;
  currentWeek: number | null;
  totalWeeks: number | null;
  progress: number;
  adherence: number | null;
  alertCount: number;
  /** La alerta más urgente, para pintarla sin abrir la ficha. */
  topAlert: AlertOut | null;
}

export interface CoachOverviewOut {
  athletes: number;
  sessionsLast7Days: number;
  openAlerts: number;
}


// ── La rejilla del plan ─────────────────────────────────────────────────────

/**
 * Lo que hará un ejercicio en una semana.
 *
 * Los `*Overridden` son lo que hace útil la pantalla: sin ellos el coach no
 * puede distinguir un número que puso él de uno que calculó el motor, y no
 * sabría qué está a punto de pisar.
 */
export interface PlanCellOut {
  weekNumber: number;
  isDeload: boolean;
  sets: number;
  /** null cuando no hay ningún peso que mostrar: la celda pinta —. */
  loadKg: number | null;
  /** El % que fijó el coach para esta semana, si lo hizo. */
  loadPercent: number | null;
  /** La marca usada para resolverlo, o null si no aplica. */
  oneRmKg: number | null;
  /** True si hace falta una marca de 1RM que todavía no existe. */
  needsOneRm: boolean;
  repLo: number;
  repHi: number;
  /** Reps de cada serie si no van todas iguales. null = todas igual. */
  setReps?: [number, number][] | null;
  targetRir: number;
  restSeconds: number;
  /** Back-off de la semana. null = sin back-off. */
  backoffSets: number | null;
  backoffReps: number | null;
  /** null si va por % y el atleta no tiene marca. */
  backoffLoadKg: number | null;
  backoffLoadPercent: number | null;
  backoffNeedsOneRm: boolean;
  /** Técnica del último set. null = sin técnica (y siempre en el deload). */
  technique: Technique | null;
  techniqueRounds: number | null;
  techniqueAmount: number | null;
  setsOverridden: boolean;
  loadOverridden: boolean;
  repsOverridden: boolean;
  rirOverridden: boolean;
}

export interface PlanRowOut {
  mesocycleExerciseId: string;
  dayNumber: number;
  name: string;
  muscle: string;
  equipment: string;
  note: string | null;
  weeks: PlanCellOut[];
}

/** Una vez anterior que el atleta hizo un ejercicio, ya cerrada. */
export interface HistoryEntryOut {
  sessionId: string;
  completedAt: string;
  weekNumber: number;
  isDeload: boolean;
  /** Fue en otro bloque: el historial cruza mesociclos. */
  otherBlock: boolean;
  targetRir: number;
  /** Solo los sets hechos, en orden. */
  sets: {
    weightKg: number | null;
    reps: string | null;
    subSets: string | null;
    /** El peso escrito como texto ("banda verde"). */
    loadNote?: string | null;
  }[];
  feedback: Feedback | null;
}

export interface PlanGridOut {
  mesocycleId: string;
  name: string;
  goal: TrainingGoal;
  totalWeeks: number;
  currentWeekIndex: number;
  daysPerWeek: number;
  days: MesocycleDayOut[];
  /** Ordenadas por (día, posición). */
  rows: PlanRowOut[];
}

// ── Marcas de fuerza (1RM) ──────────────────────────────────────────────────

export type OneRepMaxSource = 'test' | 'competicion' | 'estimada';

export interface OneRepMaxIn {
  exerciseId: string;
  valueKg: number;
  /** ISO 8601. El día del TEST, no el de hoy. */
  achievedOn: string;
  source: OneRepMaxSource;
  note: string | null;
}

/** El mejor set de una sesión en un ejercicio. */
export interface ProgressPointOut {
  /** YYYY-MM-DD */
  day: string;
  e1rmKg: number;
  /** Solo variantes con ratio: el 1RM estimado traducido a competición. */
  competitionE1rmKg: number | null;
  weightKg: number;
  reps: number;
}

export interface ExerciseProgressOut {
  exerciseId: string;
  name: string;
  muscle: string;
  /** Movimiento de competición, si es una variante con ratio. */
  variantOf: string | null;
  /** De la sesión más antigua a la más nueva. */
  points: ProgressPointOut[];
  bestE1rmKg: number;
}

export interface WeekVolumeOut {
  /** El lunes de esa semana, YYYY-MM-DD. */
  weekStart: string;
  /** Sets hechos de verdad: los "no se hizo" no cuentan. */
  hardSets: number;
  tonnageKg: number;
  sessions: number;
}

export interface ProgressOut {
  exercises: ExerciseProgressOut[];
  /** Las últimas semanas sin huecos: una semana sin entrenar sale en 0. */
  weeks: WeekVolumeOut[];
  /** Series por músculo de las últimas 4 semanas, sin básicos. */
  muscles: { muscle: string; sets: number }[];
}

export interface OneRepMaxOut {
  id: string;
  exerciseId: string;
  exerciseName: string;
  muscle: string;
  valueKg: number;
  achievedOn: string;
  source: OneRepMaxSource;
  note: string | null;
  /** True si es la vigente de ese ejercicio: la más reciente por fecha. */
  current: boolean;
}

// ── Nutrición ───────────────────────────────────────────────────────────────

export type Sex = 'm' | 'f';
export type ActivityLevel = 'sedentario' | 'poco_activo' | 'activo' | 'muy_activo';
export type NutritionPhase = 'mantener' | 'volumen' | 'definicion';

export interface BodyIn {
  sex: Sex;
  /** YYYY-MM-DD */
  birthdate: string;
  heightCm: number;
  /** Lo que se mueve FUERA del gym. */
  activityLevel: ActivityLevel;
}
export type BodyOut = BodyIn;

export interface WeightIn {
  clientId: string;
  measuredOn: string;
  kg: number;
}
export interface WeightOut {
  measuredOn: string;
  kg: number;
}

/** null = lo calcula la app. */
export interface NutritionPlanOut {
  phase: NutritionPhase;
  trainingKcal: number | null;
  trainingProteinG: number | null;
  trainingCarbsG: number | null;
  trainingFatG: number | null;
  restKcal: number | null;
  restProteinG: number | null;
  restCarbsG: number | null;
  restFatG: number | null;
  /** Solo informativo: lo que mueve las kcal es el ritmo. */
  targetWeightKg: number | null;
  /** kg por semana; negativo = bajar. Si está, manda sobre la fase. */
  weeklyRateKg: number | null;
}
export type NutritionPlanIn = NutritionPlanOut;

export interface PortionIO {
  label: string;
  grams: number;
}

/** Valores por 100 g. */
export interface FoodIn {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  portions: PortionIO[];
}
export interface FoodOut extends FoodIn {
  id: string;
  nameNorm: string;
  source: 'incap' | 'custom' | 'off';
  /** El código INCAP o el de barras (Open Food Facts); null en los propios. */
  sourceCode: string | null;
  updatedAt: string;
  /** Solo en una sincronización con `since`: hay que quitarlo de la copia. */
  deleted: boolean;
}
export interface FoodsSyncOut {
  foods: FoodOut[];
  /** Lo que se manda como `since` la próxima vez. */
  serverTime: string;
}

export interface MealIn {
  clientId: string;
  eatenOn: string;
  meal: 'desayuno' | 'almuerzo' | 'cena' | 'merienda';
  foodId: string;
  grams: number;
}
export interface MealOut extends MealIn {
  foodName: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface MacrosOut {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface NutritionDayOut {
  day: string;
  trainingDay: boolean;
  /** null si falta el perfil corporal o el peso. */
  targets: MacrosOut | null;
  totals: MacrosOut;
  meals: MealOut[];
  waterMl: number;
  /** null si no hay peso apuntado. */
  waterGoalMl: number | null;
  water: WaterOut[];
  activities: ActivityOut[];
  /** Lo que suman las actividades a la meta del día. */
  activityKcal: number;
  micros: MicrosOut;
}

/** Lo que suman las comidas del día cuyo alimento tiene el dato. */
export interface MicrosOut {
  fiberG: number;
  calciumMg: number;
  ironMg: number;
  vitaminCMg: number;
  sodiumMg: number;
  /** Cuántas comidas traen micronutrientes: el total es "al menos". */
  mealsWithData: number;
}

export interface WaterOut {
  clientId: string;
  day: string;
  ml: number;
}

export interface ActivityCatalogOut {
  code: string;
  name: string;
  met: number;
}
export interface ActivityIn {
  clientId: string;
  day: string;
  activity: string;
  minutes: number;
}
export interface ActivityOut extends ActivityIn {
  name: string;
  /** Las calcula el servidor con el último peso. */
  kcal: number;
}

export interface FastingIO {
  clientId: string;
  startedAt: string;
  endedAt: string | null;
  goalHours: number;
}

export interface TrendWeekOut {
  /** El lunes de esa semana. */
  weekStart: string;
  daysLogged: number;
  avgKcal: number | null;
  avgProteinG: number | null;
}

/** Un producto de Open Food Facts todavía sin importar. Por 100 g. */
export interface OffProductOut {
  code: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface RecipeIn {
  name: string;
  ingredients: { foodId: string; grams: number }[];
  /** El peso del plato ya hecho; sin él, la suma de los ingredientes. */
  cookedWeightG: number | null;
  portions: PortionIO[];
}

/** El token de los widgets del celular. Se ve una sola vez: el servidor guarda su hash. */
export interface WidgetTokenOut {
  token: string;
}
