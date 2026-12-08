# Nutrición en the-cage — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el atleta registre lo que come (también sin señal) contra metas diarias que calcula el servidor según su cuerpo, su fase y si entrenó, y que su coach vea el diario y ajuste las metas.

**Architecture:** El servidor es la fuente de verdad. Fórmulas puras en `app/domain/nutrition.py`, tablas y rutas nuevas siguiendo el patrón de los 1RM. El celular guarda una copia del catálogo y su diario en SQLite, y sube comidas y pesos por la cola de sync que ya existe.

**Tech Stack:** FastAPI + SQLAlchemy 2 async + Alembic + pytest (`services/api`); Expo 57 + expo-router + expo-sqlite + vitest (`apps/mobile`).

**Spec:** `docs/superpowers/specs/2026-12-08-nutricion-design.md`

## Global Constraints

- Todo el texto visible, docstrings nuevos y mensajes de commit **en español**, con el tono de los archivos vecinos. Cada commit termina con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Ni una línea de OpenNutriTracker** (GPLv3). Solo se reimplementan fórmulas y valores públicos.
- **Sin dependencias nuevas** (ni pip ni npm). El celular queda en JavaScript puro para que llegue por OTA.
- No se tocan `packages/engine` ni `golden/`.
- DTOs en camelCase heredando de `ApiModel` (`app/api/dto.py`). Los parámetros de query con alias explícito (`Query(alias="...")`), como en `records.py`.
- Lo ajeno → 404 (nunca 403). El atleta que intenta algo que solo hace el coach → 403.
- Una comida o un peso que el celular mandó válidos **nunca** reciben 4xx por algo que cambió después en el servidor: la cola descarta cualquier 4xx que no sea 401 o 402 (`apps/mobile/src/sync/queue.ts:158-170`).
- Hora local del gym: `MANAGUA = timezone(timedelta(hours=-6))`. Es un offset fijo, porque Nicaragua no tiene horario de verano. No se usa `zoneinfo`: en Windows y en imágenes slim no trae datos de zonas.
- Constantes de nutrición en un solo bloque, con un comentario `ponytail:` que diga que son ajustables.

## Review Focus

1. **Comida registrada offline de un alimento que el coach borró antes de que suba** → se guarda con los valores del alimento borrado. Test en la Tarea 5.
2. **El mismo `clientId` reenviado** (llegó la petición y se perdió la respuesta) → una sola comida, y el segundo envío devuelve lo mismo. Test en la Tarea 5.
3. **Atleta sin perfil corporal o sin ningún peso** → los días salen con `targets: null` y totales normales, nunca un 500. Test en la Tarea 5.
4. **Set marcado a las 23:30 de Managua** (05:30 UTC del día siguiente) → cuenta como entreno del día local, no del siguiente. Test en la Tarea 5.
5. **"platano" en minúsculas y sin tilde encuentra "Plátano maduro"**, y "PLÁTANO" también. Test en la Tarea 7.

---

### Task 1: Fórmulas de metas

**Files:**
- Create: `services/api/app/domain/nutrition.py`
- Test: `services/api/tests/test_nutrition_calc.py`

**Interfaces:**
- Produces:
  - `class Sex(StrEnum)`: `M="m"`, `F="f"`
  - `class ActivityLevel(StrEnum)`: `SEDENTARIO="sedentario"`, `POCO_ACTIVO="poco_activo"`, `ACTIVO="activo"`, `MUY_ACTIVO="muy_activo"`
  - `class Phase(StrEnum)`: `MANTENER="mantener"`, `VOLUMEN="volumen"`, `DEFINICION="definicion"`
  - `@dataclass(frozen=True) class Body(sex: Sex, age_years: int, height_cm: float, weight_kg: float, activity: ActivityLevel)`
  - `@dataclass(frozen=True) class Overrides(kcal: int | None = None, protein_g: int | None = None, carbs_g: int | None = None, fat_g: int | None = None)`
  - `@dataclass(frozen=True) class Targets(kcal: int, protein_g: int, carbs_g: int, fat_g: int)`
  - `def age_on(birthdate: date, day: date) -> int`
  - `def rest_tdee(body: Body) -> float`
  - `def daily_targets(body: Body, phase: Phase, training_day: bool, overrides: Overrides | None = None) -> Targets`

- [ ] **Step 1: Write the failing tests**

```python
H = Body(Sex.M, 30, 180, 80, ActivityLevel.ACTIVO)
M = Body(Sex.F, 25, 165, 60, ActivityLevel.SEDENTARIO)

def test_tdee_iom_hombre(): assert round(rest_tdee(H)) == 3165
def test_tdee_iom_mujer(): assert round(rest_tdee(M)) == 1948
def test_descanso_mantener(): assert daily_targets(H, Phase.MANTENER, False) == Targets(3165, 160, 433, 88)
def test_entreno_suma_met_por_kg_por_hora(): assert daily_targets(H, Phase.MANTENER, True).kcal == 3665
def test_definicion(): assert daily_targets(H, Phase.DEFINICION, False) == Targets(2665, 176, 324, 74)
def test_volumen(): assert daily_targets(H, Phase.VOLUMEN, False).kcal == 3465
def test_override_solo_kcal_recalcula_el_resto():
    assert daily_targets(H, Phase.MANTENER, False, Overrides(kcal=2500)) == Targets(2500, 160, 310, 69)
def test_los_cuatro_overrides_salen_tal_cual():
    assert daily_targets(H, Phase.MANTENER, False, Overrides(2000, 150, 150, 70)) == Targets(2000, 150, 150, 70)
def test_carbos_nunca_negativos():
    assert daily_targets(H, Phase.MANTENER, False, Overrides(kcal=2000, protein_g=400)).carbs_g == 0
def test_edad_antes_y_despues_del_cumple():
    assert age_on(date(1996, 6, 15), date(2026, 6, 14)) == 29
    assert age_on(date(1996, 6, 15), date(2026, 6, 15)) == 30
```

- [ ] **Step 2: Run** `pytest tests/test_nutrition_calc.py -v` → FAIL (`ModuleNotFoundError: app.domain.nutrition`)

- [ ] **Step 3: Implement `app/domain/nutrition.py`**
  - **Constantes:** PA por nivel {sedentario 1.0, poco_activo 1.12 h / 1.14 m, activo 1.27, muy_activo 1.54 h / 1.45 m}; `TRAINING_MET = 5.0`; `TRAINING_HOURS = 1.25`; ajuste por fase {mantener 0, volumen +300, definicion −500}; proteína g/kg {2.0, definicion 2.2}; `FAT_SHARE = 0.25`.
  - **IOM 2005** con la altura en metros: hombre `864 − 9.72·edad + PA·(14.2·kg + 503·m)`; mujer `387 − 7.31·edad + PA·(10.9·kg + 660.7·m)`.
  - **Orden de resolución:**
    1. `kcal` = override, o `round(tdee + MET·kg·horas si es entreno + ajuste de fase)`.
    2. `protein_g` = override, o `round(g_kg·kg)`.
    3. `fat_g` = override, o `round(FAT_SHARE·kcal/9)`.
    4. `carbs_g` = override, o `max(0, round((kcal − 4·p − 9·f)/4))`.

- [ ] **Step 4: Run** `pytest tests/test_nutrition_calc.py -v` → PASS. También `ruff check app tests && ruff format --check app tests`.

- [ ] **Step 5: Commit** — `Nutricion: metas diarias con IOM 2005, dia de entreno y fase`

---

### Task 2: Tablas y migración

**Files:**
- Create: `services/api/app/models/nutrition.py`
- Create: `services/api/migrations/versions/20261208_<rev>_nutricion.py` (autogenerada y revisada a mano; `down_revision = "f2a4c6e8b0d1"`)
- Modify: `services/api/app/models/__init__.py` (importar y reexportar las 5 clases)
- Test: `services/api/tests/test_schema.py` (agregar casos)

**Interfaces:**
- Consumes: los enums `Sex`, `ActivityLevel` y `Phase` de la Tarea 1, con `enum_check` de `app/models/_helpers.py`.
- Produces (todos con `TimestampMixin`, ids `Uuid` con `new_uuid`):
  - `AthleteBody`: `athlete_id` (PK, FK users CASCADE), `sex`, `birthdate: date`, `height_cm: float` (CHECK 100–250), `activity_level`.
  - `BodyWeight`: `id`, `client_id: str(36)` UNIQUE, `athlete_id` (FK CASCADE, index), `measured_on: date`, `kg: float` (CHECK 20–400).
  - `NutritionPlan`: `athlete_id` (PK, FK CASCADE), `phase` (default `mantener`), `training_kcal`, `training_protein_g`, `training_carbs_g`, `training_fat_g`, `rest_kcal`, `rest_protein_g`, `rest_carbs_g`, `rest_fat_g` (todas `int | None`, CHECK ≥ 0), `set_by_id` (FK users SET NULL).
  - `Food`:
    - Columnas: `id`, `name: str(120)`, `name_norm: str(120)` (index), `source` (`incap` | `custom`, CHECK), `source_code: str(20) | None`, `kcal`, `protein_g`, `carbs_g`, `fat_g: float` (por 100 g, CHECK ≥ 0), `portions: JSON` (lista de `{"label": str, "grams": float}`), `created_by_id` (FK SET NULL), `deleted_at: datetime | None`.
    - `UniqueConstraint("source", "source_code")`.
  - `MealEntry`: `id`, `client_id: str(36)` UNIQUE, `athlete_id` (FK CASCADE, index), `eaten_on: date` (index), `meal` (`desayuno` | `almuerzo` | `cena` | `merienda`, CHECK), `food_id` (FK foods **RESTRICT**: los alimentos se borran de forma suave, nunca de verdad), `grams: float` (CHECK > 0), `food_name: str(120)`, `kcal`, `protein_g`, `carbs_g`, `fat_g: float`, `deleted_at: datetime | None`.
  - `MealSlot(StrEnum)` y `FoodSource(StrEnum)` en `app/models/nutrition.py`.
  - `def normalize_name(s: str) -> str` en `app/models/nutrition.py`: minúsculas, sin tildes (`unicodedata` NFD, sin las marcas `Mn`), espacios colapsados, `strip`. La Tarea 7 implementa la misma regla en TypeScript.

- [ ] **Step 1: Write the failing tests** en `test_schema.py`:
  - `test_normalize_name`: `normalize_name("  Plátano   MADURO ") == "platano maduro"` y `normalize_name("Ñame") == "name"`.
  - `test_meal_rechaza_gramos_cero`: insertar un `MealEntry` con `grams=0` lanza `IntegrityError`.
  - `test_food_no_se_borra_si_tiene_comidas`: un `session.delete(food)` con una comida que lo referencia lanza `IntegrityError`.
- [ ] **Step 2: Run** `pytest tests/test_schema.py -v` → FAIL (falla el import)
- [ ] **Step 3:** Escribir los modelos. Generar la migración con `alembic revision --autogenerate -m "nutricion"` y renombrar el archivo al formato de fecha que usan los demás. Revisar que tenga los CHECK y que el `downgrade()` borre las 5 tablas.
- [ ] **Step 4: Run** `alembic upgrade head && alembic check && pytest tests/test_schema.py -v` → PASS, sin diferencias pendientes.
- [ ] **Step 5: Commit** — `Nutricion: tablas de perfil corporal, peso, plan, alimentos y comidas`

---

### Task 3: Perfil corporal, peso y plan (API)

**Files:**
- Modify: `services/api/app/api/deps.py`: se mueve `_readable_athlete` desde `records.py` como `readable_athlete(session, user, athlete_id) -> User`, con el mismo cuerpo.
- Modify: `services/api/app/api/v1/records.py`: usa `readable_athlete` de `deps`; su `_writable_athlete` se queda donde está.
- Create: `services/api/app/api/v1/nutrition.py` (`router = APIRouter(prefix="/athletes", tags=["nutricion"])`)
- Modify: `services/api/app/api/dto.py` (sección `# ── Nutricion`) y `services/api/app/main.py` (agregar `nutrition.router` a la tupla)
- Test: `services/api/tests/test_api_nutrition.py` (usa el fixture `mundo` de `tests/test_api_permissions.py`, como `test_api_records.py`)

**Interfaces:**
- DTOs:
  - `BodyIn` / `BodyOut`: `sex`, `birthdate`, `heightCm` (100–250), `activityLevel`.
  - `WeightIn`: `clientId` (36 chars), `measuredOn`, `kg` (20–400). `WeightOut`: `measuredOn`, `kg`.
  - `NutritionPlanIn` / `NutritionPlanOut`: `phase` y las 8 metas opcionales `trainingKcal`, `trainingProteinG`, `trainingCarbsG`, `trainingFatG`, `restKcal`, `restProteinG`, `restCarbsG`, `restFatG` (`int | None`, ≥ 0).
- Rutas:

| Ruta | Quién | Respuesta |
|---|---|---|
| `GET /athletes/{id}/body` | `readable_athlete` | `BodyOut \| None` (200 con `null` si no lo ha llenado) |
| `PUT /athletes/{id}/body` | el propio atleta o su coach | `BodyOut` |
| `POST /athletes/{id}/weights` | el propio atleta o su coach | 201 `WeightOut`; el mismo `clientId` otra vez da 200 con el registro original |
| `GET /athletes/{id}/weights?limit=30` | `readable_athlete` | lista, el más reciente primero |
| `GET /athletes/{id}/nutrition-plan` | `readable_athlete` | `NutritionPlanOut`; sin fila, `phase="mantener"` y todo `null` |
| `PUT /athletes/{id}/nutrition-plan` | solo su coach (el atleta recibe 403 `"Las metas las ajusta tu coach"`) | `NutritionPlanOut`, con `set_by_id` del coach |

- [ ] **Step 1: Write the failing tests:**
  - `test_el_atleta_llena_su_perfil_y_lo_ve_su_coach`
  - `test_coach_ajeno_recibe_404_en_body_weights_y_plan`
  - `test_peso_idempotente_por_client_id`: dos POST iguales → 201 y luego 200, y `GET weights` tiene 1.
  - `test_el_atleta_no_toca_su_plan`: 403.
  - `test_plan_por_defecto_es_mantener`
  - `test_records_sigue_igual`: correr `tests/test_api_records.py` completo sin cambios.
- [ ] **Step 2: Run** `pytest tests/test_api_nutrition.py -v` → FAIL (404 en rutas que no existen)
- [ ] **Step 3:** Implementar el movimiento a `deps.py`, los DTOs y las rutas.
- [ ] **Step 4: Run** `pytest tests/test_api_nutrition.py tests/test_api_records.py -v` → PASS
- [ ] **Step 5: Commit** — `Nutricion: perfil corporal, registro de peso y plan del coach`

---

### Task 4: Catálogo de alimentos (API)

**Files:**
- Create: `services/api/app/api/v1/foods.py` (`router = APIRouter(prefix="/foods", tags=["alimentos"])`), registrado en `main.py`
- Modify: `services/api/app/api/dto.py`
- Test: `services/api/tests/test_api_foods.py`

**Interfaces:**
- DTOs:
  - `PortionIO`: `label` (1–40), `grams` (> 0, ≤ 2000).
  - `FoodIn`: `name` (1–120), `kcal`, `proteinG`, `carbsG`, `fatG` (≥ 0; por 100 g), `portions: list[PortionIO]` (máx. 6).
  - `FoodOut`: `id`, `name`, `nameNorm`, `source`, los 4 valores, `portions`, `updatedAt`, `deleted: bool`.
  - `FoodsSyncOut`: `foods: list[FoodOut]`, `serverTime: datetime`. El celular manda `serverTime` como el próximo `since`.
- Rutas:

| Ruta | Quién | Comportamiento |
|---|---|---|
| `GET /foods?since=<iso>` | cualquier `ActiveUser` | Sin `since`: todos los **no borrados**. Con `since`: todos los que tengan `updated_at > since`, **borrados incluidos** (`deleted: true`). Cuando hay `deleted_at`, se toma `max(updated_at, deleted_at)` como `updated_at`. |
| `POST /foods` | `CoachUser` | 201, `source="custom"`, `created_by_id` = el coach |
| `PUT /foods/{id}` | `CoachUser` | Un `custom` se edita libre. Un `incap` solo acepta cambios en `portions`: si el nombre o algún valor difiere, 403 `"Los alimentos del INCAP no se editan, solo sus porciones"`. |
| `DELETE /foods/{id}` | `CoachUser` | `custom`: borrado suave (`deleted_at = now`) y 204. `incap`: 403. Si no existe: 404. |

- [ ] **Step 1: Write the failing tests:**
  - `test_el_atleta_lee_pero_no_crea`: GET 200, POST 403.
  - `test_since_trae_solo_lo_nuevo_y_los_borrados`
  - `test_incap_solo_acepta_porciones`: crear la fila INCAP directo con la sesión de test.
  - `test_borrar_incap_403`
  - `test_name_norm_se_calcula`: POST `"Plátano Maduro"` → `nameNorm == "platano maduro"`.
- [ ] **Step 2: Run** `pytest tests/test_api_foods.py -v` → FAIL
- [ ] **Step 3:** Implementar. `name_norm` sale siempre de `normalize_name` (Tarea 2).
- [ ] **Step 4: Run** `pytest tests/test_api_foods.py -v` → PASS
- [ ] **Step 5: Commit** — `Nutricion: catalogo de alimentos con sincronizacion incremental`

---

### Task 5: Comidas y días (API)

**Files:**
- Create: `services/api/app/services/nutrition.py`
- Modify: `services/api/app/api/v1/nutrition.py`, `services/api/app/api/dto.py`
- Test: `services/api/tests/test_api_nutrition_days.py`

**Interfaces:**
- Consumes: `daily_targets`, `Body`, `Overrides`, `age_on` (Tarea 1); los modelos (Tarea 2); `readable_athlete` (Tarea 3).
- Produces:
  - Servicio:
    - `MANAGUA: timezone`
    - `async def training_days(session, athlete_id: UUID, start: date, end: date) -> set[date]`: fechas locales de Managua de los `SetLog` con `done=True` y `logged_at` no nulo, cruzando `SetLog → SessionExercise → TrainingSession → Mesocycle.athlete_id`. La consulta pide `logged_at` en `[start − 1 día, end + 2 días)` en UTC y filtra en Python tras convertir a `MANAGUA`.
    - `async def build_days(session, athlete_id: UUID, start: date, end: date) -> list[NutritionDayOut]`. Usa el **último** `BodyWeight` (el más reciente, sin importar el día) y `age_on(birthdate, día)`. Si falta el cuerpo o el peso, `targets = None`.
  - DTOs:
    - `MealIn`: `clientId` (36), `eatenOn`, `meal`, `foodId`, `grams` (> 0, ≤ 5000).
    - `MealOut`: `clientId`, `eatenOn`, `meal`, `foodId`, `foodName`, `grams`, `kcal`, `proteinG`, `carbsG`, `fatG`, con valores redondeados a 1 decimal.
    - `MacrosOut`: `kcal`, `proteinG`, `carbsG`, `fatG` (float).
    - `NutritionDayOut`: `day`, `trainingDay: bool`, `targets: MacrosOut | None`, `totals: MacrosOut`, `meals: list[MealOut]` (sin las borradas, ordenadas por `meal` y luego `created_at`).
  - Rutas:

| Ruta | Quién | Comportamiento |
|---|---|---|
| `GET /athletes/{id}/nutrition/days?from=&to=` | `readable_athlete` | Rango obligatorio, de 31 días como máximo (si no, 422). Un elemento por día, incluidos los vacíos. |
| `POST /athletes/{id}/meals` | solo el propio atleta (el coach recibe 403 `"Las comidas las registra el atleta"`; un tercero, 404) | Upsert por `clientId`. Busca el `Food` **aunque esté borrado** y guarda la copia de `food_name` y macros = valor por 100 g × gramos / 100. Si el `clientId` ya existe para otro atleta: 404. Si el `foodId` no existió nunca: 404. Respuesta 200 `MealOut`. |
| `DELETE /athletes/{id}/meals/{client_id}` | solo el propio atleta | Borrado suave. Responde 204 **siempre**, también si no existe o ya estaba borrada. |

- [ ] **Step 1: Write the failing tests:**
  - `test_dia_con_totales_y_metas`: perfil + peso + 2 comidas → totales correctos y `targets.kcal` igual a lo que da `daily_targets`.
  - `test_sin_perfil_targets_null` (Review Focus 3).
  - `test_comida_de_alimento_borrado_se_guarda` (Review Focus 1).
  - `test_client_id_repetido_no_duplica` (Review Focus 2): el segundo POST con `grams` distinto **actualiza** esa misma comida y el día tiene 1.
  - `test_borrar_inexistente_204`
  - `test_editar_alimento_no_cambia_comidas_pasadas`: comida → PUT del alimento con otras kcal → el día conserva las kcal viejas.
  - `test_set_23_30_managua_es_entreno_de_ese_dia` (Review Focus 4): `SetLog` `done=True` con `logged_at = 2026-12-09T05:30Z` → `trainingDay` true el 2026-12-08 y false el 2026-12-09.
  - `test_sesion_abierta_sin_sets_no_es_entreno`
  - `test_coach_ve_el_diario_y_no_registra`: GET 200 y POST 403.
  - `test_rango_mayor_a_31_dias_422`
- [ ] **Step 2: Run** `pytest tests/test_api_nutrition_days.py -v` → FAIL
- [ ] **Step 3:** Implementar el servicio y las rutas. Para crear sets en los tests, reutilizar los helpers que ya usan `tests/test_api_sessions.py` y `tests/test_progress.py`.
- [ ] **Step 4: Run** `pytest -q` (la suite completa) → PASS. También `ruff check . && ruff format --check .`.
- [ ] **Step 5: Commit** — `Nutricion: diario de comidas idempotente y dias con metas`

---

### Task 6: Alimentos de aquí (semilla) + platos para revisar

**Files:**
- Create: `services/api/data/foods_ca.csv`
- Create: `services/api/scripts/seed_foods.py`
- Create: `docs/nutricion/platos-tipicos-revision.md`
- Modify: `services/api/DESPLIEGUE.md` (agregar `python -m scripts.seed_foods` junto a `seed_exercises`) y `services/api/README.md` (tabla de scripts)
- Test: `services/api/tests/test_seed_foods.py`

**Interfaces:**
- CSV, UTF-8, con una línea de encabezado comentada (`# Fuente: INCAP, Tabla de Composición de Alimentos de Centroamérica, 2.ª ed., valores por 100 g de parte comestible`). Columnas: `source_code,name,kcal,protein_g,carbs_g,fat_g,portions`, donde `portions` va como `1 taza=180|1 unidad=50`.
- `@dataclass(frozen=True) class FoodSeed(source_code: str, name: str, kcal: float, protein_g: float, carbs_g: float, fat_g: float, portions: tuple[tuple[str, float], ...])`
- `def load_csv(path: Path = DATA) -> list[FoodSeed]`
- `async def seed() -> tuple[int, int]`: devuelve (creados, actualizados). Es idempotente por `(source="incap", source_code)` y nunca toca los `custom`.
- `def main()` con `if __name__ == "__main__"`, igual que `scripts/seed_exercises.py`.

**Datos:**
- **Unos 150 alimentos** que de verdad comen los atletas: granos y cereales (arroz, frijol rojo y negro, maíz, tortilla, pan, avena, pastas), tubérculos y plátanos (papa, yuca, quequisque, plátano verde y maduro, guineo), carnes (pollo con y sin piel, res magra, cerdo, pescado, atún en agua, huevo), lácteos (leche entera y descremada, queso seco y fresco, cuajada, crema, yogur), grasas (aceite, mantequilla, aguacate, maní), frutas, verduras y bebidas comunes (café, gaseosa, jugo).
- **Los valores se transcriben del PDF del INCAP** (descargarlo de incap.int). En el commit se dice qué edición y qué páginas se usaron.
- **Los platos típicos NO entran al CSV.** Van a `docs/nutricion/platos-tipicos-revision.md` como tabla: plato, receta supuesta (ingredientes y gramos), y los valores por 100 g calculados desde los ingredientes del CSV. Son unos 20: gallo pinto, nacatamal, vigorón, indio viejo, quesillo, baho, sopa de mondongo, vaho, tajadas con queso, carne asada típica, arroz a la valenciana, tamal pisque, rosquillas, atol, pinolillo, chicha, sopa de frijoles, huevos rancheros, enchilada nica, fritanga (pollo).

- [ ] **Step 1: Write the failing tests:**
  - `test_csv_carga_y_tiene_al_menos_140`
  - `test_codigos_y_nombres_unicos`
  - `test_atwater_cuadra`: para cada fila, `abs(4p + 4c + 9f − kcal) ≤ max(25, 0.2·kcal)`. Así se caza un dedazo; las excepciones legítimas, como el café, van en un set explícito dentro del test.
  - `test_porciones_positivas`
  - `test_seed_es_idempotente`: correr `seed()` dos veces sobre la sesión de test → la segunda da `(0, n)` y no hay duplicados.
- [ ] **Step 2: Run** `pytest tests/test_seed_foods.py -v` → FAIL
- [ ] **Step 3:** Escribir el script y transcribir el CSV.
- [ ] **Step 4: Run** `pytest tests/test_seed_foods.py -v` → PASS
- [ ] **Step 5:** Escribir `docs/nutricion/platos-tipicos-revision.md`.
- [ ] **Step 6: Commit** — `Nutricion: semilla de ~150 alimentos del INCAP y platos tipicos para revisar`
- [ ] **Step 7: PARAR y pedir al usuario que revise la tabla de platos.** Cargarlos (`data/dishes_ca.csv` + `seed_foods.py` los lee como `custom` con `source_code` = `plato-<slug>`, + su test) es una tarea aparte, **solo después** de que el usuario apruebe. No bloquea las tareas 7–11.

---

### Task 7: Lógica pura del celular

**Files:**
- Create: `apps/mobile/src/lib/nutrition.ts`
- Modify: `apps/mobile/src/lib/unsent.ts`: `UnsentRow.kind` pasa a `'sets' | 'feedback' | 'complete' | 'meal_upsert' | 'meal_delete' | 'weight'`; `unsentFor` ignora los nuevos.
- Test: `apps/mobile/src/lib/nutrition.test.ts`, `apps/mobile/src/lib/unsent.test.ts` (agregar un caso)

**Interfaces:**
- Produces:
  - `export const MEALS = ['desayuno', 'almuerzo', 'cena', 'merienda'] as const; export type MealSlot = typeof MEALS[number]`
  - `export interface Macros { kcal: number; proteinG: number; carbsG: number; fatG: number }`
  - `export interface LocalMeal extends Macros { clientId: string; eatenOn: string; meal: MealSlot; foodId: string; foodName: string; grams: number }`
  - `export function normalizeName(s: string): string`: misma regla que `normalize_name` en Python.
  - `export function mealMacros(per100: Macros, grams: number): Macros`: valores con 1 decimal.
  - `export function sumMacros(items: Macros[]): Macros`
  - `export function pendingMealIds(rows: UnsentRow[]): { upserts: Set<string>; deletes: Set<string> }`
  - `export function mergeDay(server: LocalMeal[], local: LocalMeal[], pending: { upserts: Set<string>; deletes: Set<string> }): LocalMeal[]`: lo del servidor, más las locales cuyo `clientId` sigue en `upserts` (gana la versión local), menos las que están en `deletes`.

- [ ] **Step 1: Write the failing tests:**
  - `normalizeName('  Plátano   MADURO ') === 'platano maduro'`, `normalizeName('PLÁTANO') === 'platano'` (Review Focus 5) y `normalizeName('Ñame') === 'name'`.
  - `mealMacros({kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3}, 180)` → `{kcal: 234, proteinG: 4.9, carbsG: 50.4, fatG: 0.5}`.
  - `mergeDay`: una comida local pendiente que no está en el servidor aparece; una del servidor con `clientId` en `deletes` desaparece; una local que ya no está pendiente ni en el servidor desaparece.
  - En `unsent.test.ts`: filas `meal_upsert` no cambian el resultado de `unsentFor`.
- [ ] **Step 2: Run** `npm test` (desde `apps/mobile`) → FAIL
- [ ] **Step 3:** Implementar.
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS
- [ ] **Step 5: Commit** — `Nutricion: normalizar nombres, sumar macros y fusionar el dia con lo pendiente`

---

### Task 8: Datos y sync del celular

**Files:**
- Modify: `apps/mobile/src/db/index.ts`: migración `current < 6`.
- Create: `apps/mobile/src/db/nutrition.ts`
- Modify: `apps/mobile/src/api/types.ts`, `apps/mobile/src/api/endpoints.ts`
- Modify: `apps/mobile/src/sync/queue.ts`: `QueueKind` + las funciones `enqueue*` + los casos nuevos en `send()`.
- Create: `apps/mobile/src/sync/nutrition.ts`

**Interfaces:**
- Consumes: Tarea 7 y los DTOs de las tareas 3–5 (en camelCase).
- Produces:
  - **SQLite v6:**
    - `foods(id TEXT PK, name TEXT, name_norm TEXT, source TEXT, kcal REAL, protein_g REAL, carbs_g REAL, fat_g REAL, portions TEXT, updated_at TEXT)`, con índice en `name_norm`.
    - `meal_entries(client_id TEXT PK, eaten_on TEXT, meal TEXT, food_id TEXT, food_name TEXT, grams REAL, kcal REAL, protein_g REAL, carbs_g REAL, fat_g REAL)`, con índice en `eaten_on`.
    - El `since` del catálogo va en la tabla `settings` que ya existe, con la clave `foods_since`.
    - La spec mencionaba una tabla local de pesos; no hace falta, porque el peso solo se escribe por la cola y se lee del servidor.
  - **`src/db/nutrition.ts`:**
    - `applyFoods(foods: FoodOut[]): Promise<void>`: upsert, y borra los que vienen con `deleted`.
    - `searchFoods(query: string, limit = 30): Promise<LocalFood[]>`: `LIKE` con `%normalizeName(query)%`; primero los que empiezan por el término.
    - `getFoodsSince(): Promise<string | null>`, `setFoodsSince(iso: string): Promise<void>`
    - `listLocalMeals(day: string): Promise<LocalMeal[]>`, `saveLocalMeal(m: LocalMeal)`, `removeLocalMeal(clientId: string)`, `replaceDay(day: string, rows: LocalMeal[])`
  - **endpoints:** `getBody`, `putBody`, `postWeight`, `listWeights`, `getNutritionPlan`, `putNutritionPlan`, `nutritionDays(athleteId, from, to)`, `pushMeal(athleteId, body)`, `deleteMeal(athleteId, clientId)`, `syncFoods(since: string | null)`, `createFood`, `updateFood`, `deleteFood`.
  - **queue:**
    - `enqueueMeal(athleteId: string, body: MealIn)`, `enqueueMealDelete(athleteId: string, clientId: string)`, `enqueueWeight(athleteId: string, body: WeightIn)`.
    - El `client_id` de la fila de la cola es el `clientId` de la comida o del peso.
    - `unsentRows()` ya devuelve las filas nuevas sin tocarla.
  - **`src/sync/nutrition.ts`:**
    - `refreshFoods(): Promise<void>`: llama a `syncFoods(getFoodsSince())` → `applyFoods` → `setFoodsSince(serverTime)`.
    - `refreshDays(athleteId, from, to): Promise<NutritionDayOut[]>`: trae los días y, por cada uno, `replaceDay(day, mergeDay(server, local, pendingMealIds(await unsentRows())))`.
    - Ambas fallan en silencio si no hay red (`ApiError.offline`).

- [ ] **Step 1:** Migración 6 y `src/db/nutrition.ts`.
- [ ] **Step 2:** Tipos y endpoints.
- [ ] **Step 3:** Tipos nuevos en la cola.
- [ ] **Step 4:** `src/sync/nutrition.ts`.
- [ ] **Step 5: Run** `npm test && npm run typecheck` → PASS. Esta capa depende de expo-sqlite y no corre en vitest; la verdadera prueba es la Tarea 11.
- [ ] **Step 6: Commit** — `Nutricion: catalogo y diario locales, y comidas por la cola de sync`

---

### Task 9: Pestaña "Comida" del atleta

**Files:**
- Create: `apps/mobile/app/(tabs)/nutrition.tsx`
- Modify: `apps/mobile/app/(tabs)/_layout.tsx`: `title: 'Comida'`, icono `restaurant-outline`, `href: isCoach ? null : '/nutrition'`, ubicada después de `progress`.
- Create: `apps/mobile/src/features/nutrition/DayView.tsx`, `FoodSearch.tsx`, `BodyForm.tsx`
- Modify: `apps/mobile/app/(tabs)/settings.tsx`: una entrada "Perfil corporal" que abre `BodyForm`.

**Interfaces:**
- Consumes: Tareas 7 y 8. Los estilos salen de `src/theme/tokens.ts`. El `athleteId` es el del usuario en sesión (`useSession`).
- Comportamiento:
  - **Al abrir la pestaña:**
    - Pinta enseguida las comidas locales del día.
    - En segundo plano llama a `refreshFoods()` y a `refreshDays(hoy − 6, hoy)`, y después repinta.
    - Las metas salen del último `NutritionDayOut` guardado en memoria. Sin red y sin datos previos, muestra solo los totales.
  - **Si `targets` es null**, muestra un aviso "Completa tu perfil para ver tus metas" que abre `BodyForm`. El formulario incluye el peso de hoy, que va por `enqueueWeight`.
  - **Cabecera:** barras de kcal y proteína contra la meta, dibujadas con `View` como `ProgressPanel`, la etiqueta "Día de entreno" o "Descanso", y flechas para cambiar de día.
  - **Por cada momento** (desayuno, almuerzo, cena, merienda): la lista de comidas con sus kcal y un "+".
  - **Al tocar "+":** `FoodSearch` (búsqueda local) → elegir alimento → elegir porción o escribir gramos → Guardar. Guardar hace `saveLocalMeal` + `enqueueMeal` + `drain()`, en ese orden.
  - **Mantener presionada una comida** permite borrarla: `removeLocalMeal` + `enqueueMealDelete` + `drain()`.
  - El `clientId` sale de `newClientId()` (`src/db/index.ts`).

- [ ] **Step 1:** Implementar las pantallas.
- [ ] **Step 2: Run** `npm run typecheck && npm test` → PASS.
- [ ] **Step 3:** En el celular (`npx expo start` + Expo Go o la APK de desarrollo), con un atleta de prueba (`services/api/scripts/cuenta_prueba.py`): completar el perfil → aparecen las metas; registrar una comida → los totales cambian.
- [ ] **Step 4: Commit** — `Nutricion: pestaña Comida del atleta`

---

### Task 10: Panel del coach y editor de alimentos

**Files:**
- Create: `apps/mobile/src/features/nutrition/NutritionPanel.tsx` (`export function NutritionPanel({ athleteId }: { athleteId: string })`)
- Create: `apps/mobile/src/features/nutrition/FoodEditor.tsx`
- Modify: `apps/mobile/app/(tabs)/clients.tsx`: `<NutritionPanel athleteId={id} />` justo después de `<ProgressPanel athleteId={id} />`.

**Interfaces:**
- Consumes: `getNutritionPlan`, `putNutritionPlan`, `nutritionDays`, `getBody`, `listWeights`, `createFood`, `updateFood`, `deleteFood` y `useRemote` (`src/lib/remote.ts`), igual que `ProgressPanel`. El coach trabaja con red; no hay cola para él.
- Comportamiento:
  - **Fase:** chips mantener, volumen, definición.
  - **Metas de entreno y de descanso:** las 4 cifras, editables; dejarlas vacías significa "la calcula la app".
  - **Últimos 7 días:** fecha, entreno o descanso, kcal y proteína contra la meta. Al tocar un día se abre su diario.
  - **Perfil corporal y último peso**, de solo lectura.
  - **"Alimentos del gym"** abre `FoodEditor`: lista de los `custom` con crear, editar y borrar, y para los INCAP solo editar porciones.

- [ ] **Step 1:** Implementar.
- [ ] **Step 2: Run** `npm run typecheck && npm test` → PASS.
- [ ] **Step 3:** En el celular, con un coach de prueba: cambiar la fase → las metas del atleta cambian al refrescar.
- [ ] **Step 4: Commit** — `Nutricion: panel del coach con fase, metas y diario`

---

### Task 11: Verificación completa y entrega

- [ ] **Step 1: Run** lo mismo que CI:
  - en `services/api`: `ruff check . && ruff format --check . && alembic upgrade head && alembic check && pytest -q`
  - en `apps/mobile`: `npm test && npm run typecheck`
  - Todo en verde.
- [ ] **Step 2:** Prueba de punta a punta en el Galaxy S25+ del usuario (USB, `adb` ya autorizado), contra la API local:
  1. Completar el perfil → aparecen las metas.
  2. Modo avión → registrar "arroz blanco cocido, 1 taza" → los totales cambian al instante.
  3. Quitar el modo avión → la cola queda en 0.
  4. Con la cuenta del coach → la ficha muestra la comida.
  5. Cambiar la fase a definición → al atleta le bajan las metas.
  6. Registrar un set ese día → pasa a "Día de entreno".
- [ ] **Step 3:** **Preguntar al usuario** antes de hacer cualquier cosa que salga de su máquina:
  - push de la rama y PR
  - `fly deploy`, que corre la migración en Neon
  - `fly ssh console --command "python -m scripts.seed_foods"`
  - `eas update --channel preview`

  Nada de esto se hace sin su sí explícito.
