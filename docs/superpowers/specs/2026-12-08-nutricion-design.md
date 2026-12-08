# Nutrición en the-cage — diseño

## Contexto y por qué

El usuario instaló OpenNutriTracker (app Flutter, GPLv3, ~85k líneas) y quiere algo "más nuestro". Decisiones del usuario:

- **Vive dentro de the-cage**, no como app aparte: reutiliza cuentas, servidor (FastAPI en Fly.io, Postgres en Neon) e instalación (APK de EAS + actualizaciones OTA).
- **Lo propio:** (1) **comidas de aquí** (Nicaragua/Centroamérica) y (2) **ligada al entrenamiento**.
- **Motor sugiere, coach ajusta:** la app calcula las metas; el coach puede sobrescribirlas. Es la misma regla de todo the-cage.
- **El coach ve todo el diario** de sus atletas.
- **Funciona sin internet** (enfoque A): buscar alimentos y registrar comidas no esperan a la red.

No se copia código de OpenNutriTracker: es GPLv3 y obligaría a publicar the-cage bajo GPL. Se reimplementan ideas que no son código: fórmulas, APIs públicas y valores MET.

## Metas, no-metas, anti-metas

**Metas (fase 1)**
- Perfil corporal del atleta: sexo, fecha de nacimiento, altura y nivel de actividad fuera del gym, más un registro de peso.
- Metas diarias de kcal, proteína, carbos y grasa, distintas en día de entreno y día de descanso, según la fase de nutrición (mantener, volumen, definición). El coach puede sobrescribirlas.
- Catálogo de alimentos sembrado con alimentos centroamericanos (tabla INCAP), que los coaches pueden ampliar.
- Diario: el atleta registra alimento + gramos (o porción) en desayuno, almuerzo, cena o merienda, y ve totales contra la meta.
- El coach, en la ficha de cada atleta, ve el diario día por día, cambia la fase y sobrescribe metas.
- Todo en JavaScript del lado del celular, para que llegue por OTA sin APK nuevo.

**No-metas (por ahora)**
- Escáner de código de barras con Open Food Facts: fase 2, porque necesita cámara y APK nuevo.
- Recetas, micronutrientes, agua, ayuno, fotos con IA, Health Connect, base USDA, varios perfiles y exportar.

**Anti-metas** (cosas que harían fracasar esto aunque funcione)
- Que registrar una comida sin señal falle o se pierda.
- Que editar un alimento del catálogo reescriba las calorías de días pasados.
- Tocar el motor de entrenamiento o sus *golden cases*.
- Copiar código de OpenNutriTracker.

## Restricciones (del proyecto existente)

- **Patrón para cada feature, en el backend:** modelo → migración Alembic → DTO en `services/api/app/api/dto.py` → servicio en `app/services/` → rutas en `app/api/v1/` → registro en `app/main.py` → tests. Ejemplo a seguir: los 1RM (`app/models/training.py::OneRepMax`, `app/services/records.py`, `app/api/v1/records.py`, `tests/test_api_records.py`).
- **Mismo patrón en el celular:** `src/api/types.ts` y `src/api/endpoints.ts` → `src/features/<x>/` → pestaña en `app/(tabs)/`, que se registra en `app/(tabs)/_layout.tsx`. El panel del coach se reutiliza en `app/(tabs)/clients.tsx`, como `ProgressPanel`.
- **Acceso:** el atleta ve lo suyo, el coach a sus atletas (`coach_leads_athlete` en `app/api/deps.py`) y cualquier otro recibe 404. Sin membresía pagada aplica el 402 que ya existe.
- **Offline:**
  - SQLite local con migraciones por `PRAGMA user_version` en `apps/mobile/src/db/index.ts`; la última es la 5, así que la nueva es la 6.
  - Cola de sync en `apps/mobile/src/sync/queue.ts`, que procesa en orden. Ante errores de red, 401 y 402 se bloquea y reintenta; cualquier otro 4xx **descarta** la entrada.
  - El servidor deduplica por `client_id` UNIQUE, igual que `set_logs`.
- **Calidad:** CI corre ruff, `alembic check`, pytest, vitest y typecheck. Todo el texto de la app y los commits va en español.

## Enfoques considerados

| | Qué es | Contra |
|---|---|---|
| **A (elegido)** | Servidor como fuente de verdad. El celular guarda una copia del catálogo y sube las comidas por la cola de sync. | Más código en el celular (copia del catálogo y nuevos tipos en la cola). |
| B | Igual, pero solo con internet. | Sin señal no se registra nada; va contra cómo the-cage trata los datos del atleta. |
| Descartado | Metas también en `packages/engine` (TypeScript) con *golden cases*. | Las metas cambian una vez al día: duplicar las fórmulas no aporta nada. |
| Descartado | Todo solo en el celular. | El coach tiene que ver el diario. |

## Diseño

### Modelo de datos (servidor, `app/models/nutrition.py`)

- **`AthleteBody`** (1 por atleta): `athlete_id` PK/FK, `sex` (`m`/`f`), `birthdate`, `height_cm`, `activity_level` (`sedentario`/`poco_activo`/`activo`/`muy_activo`, sin contar el gym), `updated_at`. Lo pueden editar el atleta o su coach.
- **`BodyWeight`**: `id`, `athlete_id`, `measured_on` (fecha), `kg`, `client_id` UNIQUE. Para los cálculos se usa el registro más reciente.
- **`NutritionPlan`** (1 por atleta): `phase` (`mantener`/`volumen`/`definicion`, por defecto `mantener`), más overrides opcionales `kcal`, `protein_g`, `carbs_g` y `fat_g`, por separado para entreno y para descanso (8 columnas nullable). También `set_by_id`. Solo lo edita el coach.
- **`Food`**:
  - Identidad: `id`, `name`, `name_norm` (minúsculas, sin tildes, para buscar), `source` (`incap`/`custom`), `source_code` (el código INCAP, si viene de ahí).
  - Valores por 100 g: `kcal`, `protein_g`, `carbs_g`, `fat_g`.
  - `portions` (JSON: lista de `{label, grams}`, por ejemplo `{"label":"1 taza","grams":180}`).
  - `created_by_id`, `updated_at` y `deleted_at` (borrado suave, para que el celular se entere del borrado).
- **`MealEntry`**:
  - Qué y cuándo: `id`, `client_id` UNIQUE, `athlete_id`, `eaten_on` (fecha local del celular, `YYYY-MM-DD`), `meal` (`desayuno`/`almuerzo`/`cena`/`merienda`), `food_id`, `grams`.
  - **Copia** de `food_name`, `kcal`, `protein_g`, `carbs_g` y `fat_g` ya calculados para esos gramos (anti-meta: el historial no cambia si se edita el alimento).
  - `deleted_at`.

### Cálculo de metas (`app/domain/nutrition.py`, funciones puras)

Todas las constantes en un solo lugar, con comentario `ponytail:` de que son ajustables.
- **TDEE de descanso** con las ecuaciones IOM 2005 (altura en metros):
  - hombre: `864 − 9.72·edad + PA·(14.2·kg + 503·m)`
  - mujer: `387 − 7.31·edad + PA·(10.9·kg + 660.7·m)`
  - PA según `activity_level`: sedentario 1.0; poco activo 1.12 (h) / 1.14 (m); activo 1.27; muy activo 1.54 (h) / 1.45 (m).
- **Día de entreno** = descanso + `MET × kg × horas`, con `MET = 5.0` (entrenamiento de fuerza, Compendio 2024) y `horas = 1.25` fijas. *Decisión mía:* no se calcula con `completed_at − started_at`, porque el servidor pone esas dos horas al recibir las llamadas, y con la cola offline el "cierre" puede llegar horas o días después. Si un atleta entrena mucho más o mucho menos, el coach lo corrige con un override.
- **Fase:** mantener +0, volumen +300 kcal, definición −500 kcal.
- **Macros:**
  - proteína 2.0 g/kg (2.2 en definición)
  - grasa 25 % de las kcal
  - carbos, lo que sobra (4/4/9 kcal/g)
- **Overrides del coach** (*decisión mía*), para que los números siempre cuadren: primero se resuelven las kcal (override o calculadas). Después la proteína (override o g/kg) y la grasa (override o el 25 % de las kcal *ya resueltas*). Los carbos son el override o lo que sobra (mínimo 0). Si el coach fija los cuatro valores, se muestran tal cual, aunque no sumen exacto.
- Si falta perfil corporal o peso, se devuelve "sin metas" y la app pide completar el perfil.
- **Qué cuenta como día de entreno** (*decisión mía*): que el atleta tenga al menos un `set_log` con `logged_at` (hora del celular) en esa fecha, en hora de `America/Managua`. No basta con que se haya abierto una sesión: una sesión abierta y abandonada no cuenta. La zona es una constante del servidor, con comentario `ponytail:` (hoy todos los usuarios están en el mismo gym).

### API (`app/api/v1/nutrition.py`)

- `GET/PUT /athletes/{id}/body`: perfil corporal.
- `POST /athletes/{id}/weights`, idempotente por `client_id`. `GET` devuelve los últimos N.
- `GET/PUT /athletes/{id}/nutrition-plan`: el PUT es solo para el coach.
- `GET /athletes/{id}/nutrition/days?from=&to=`: por día, las metas resueltas, si fue entreno, los totales y las entradas. Lo usan el atleta y el coach.
- `POST /athletes/{id}/meals`: upsert idempotente por `client_id`. `DELETE /athletes/{id}/meals/{client_id}`: borrado suave e idempotente.
  - **Quién calcula las kcal de una comida** (*decisión mía*): el celular manda `food_id` + `grams` y calcula sus totales para mostrarlos sin red, pero los que se guardan los calcula el servidor desde el `Food` (aunque esté borrado de forma suave). Cuando vuelve la red, el celular refresca el día con lo del servidor. Así el atleta no puede mandar números inventados.
  - **Nunca 4xx por datos que eran válidos en el celular.** La cola (`src/sync/queue.ts:158-170`) solo reintenta ante errores de red, 401 y 402: **cualquier otro 4xx lo descarta y la comida se pierde.** Por eso el servidor acepta comidas de alimentos borrados y un `DELETE` de algo que no existe responde 204. Solo devuelve 4xx ante una petición mal formada de verdad (gramos ≤ 0, `food_id` que nunca existió, atleta ajeno).
- `GET /foods?since=<timestamp>`: los alimentos creados, editados o borrados desde ese momento, para la sincronización incremental.
- `POST/PUT/DELETE /foods`: solo coaches. **Catálogo** (*decisión mía*): uno solo para todo el gym, y cualquier coach agrega o edita alimentos `custom`. Las filas INCAP son de solo lectura, salvo que se les pueden agregar porciones. Queda fuera el admin: no tiene app móvil (`app/_layout.tsx:44-54` lo manda a `web/admin.html`) y no vale la pena una pantalla web para esto.

### Celular (`apps/mobile`)

- **SQLite, migración 6:**
  - tabla `foods`, copia del catálogo, con `name_norm` y la marca del último `since`
  - tabla `meal_entries`, el diario local, para ver los totales sin red
  - tabla `body_weights`
- **Cola de sync:** nuevos tipos `meal_upsert`, `meal_delete` y `weight`, con `client_id` generado en el celular.
  - Ojo: la cola solo se bloquea ante errores de red, 401 y 402; cualquier otro 4xx descarta la entrada (ver la sección API).
  - Hay que actualizar también `src/lib/unsent.ts`, que tiene la lista de tipos escrita a mano.
  - La lógica que se pueda probar (armar los payloads, normalizar nombres para buscar, sumar totales) va en `src/lib/`. `vitest` solo mira `src/lib/**/*.test.ts`, y `queue.ts` depende de expo-sqlite, así que no se puede probar ahí.
- **Catálogo:** se baja completo la primera vez y después en incremental al abrir la pestaña con red. La búsqueda es local, con `LIKE` sobre `name_norm`.
- **Pestaña nueva "Comida"** (solo atleta, en `app/(tabs)/nutrition.tsx`):
  - el día de hoy, con anillos o barras de kcal y proteína contra la meta (dibujados con `View`, como los gráficos actuales)
  - las comidas por momento, un botón "+" que lleva a buscar → elegir porción o gramos → guardar
  - un selector de fecha para ver días anteriores
- **Perfil corporal y peso:** se entra desde la pestaña Comida si falta, y también desde Ajustes.
- **Coach:** `src/features/nutrition/NutritionPanel.tsx`, dentro de la ficha del atleta en `clients.tsx`. Muestra la fase, las metas (editables) y el diario día por día con sus totales.
- **Catálogo para el coach:** en la misma área, una pantalla simple para agregar o editar alimentos propios (nombre, valores por 100 g y porciones).

### Datos iniciales: alimentos de aquí

- `services/api/data/foods_ca.csv`, versionado, más `scripts/seed_foods.py` (idempotente por `source_code`, con el mismo estilo que `scripts/seed_exercises.py`).
- **Lista corta curada** (*decisión del usuario*): ~150 alimentos que de verdad comen los atletas (arroz, frijoles, pollo, huevo, tortilla, plátano, queso, carnes, frutas, lácteos, pan…).
  - Los valores salen de la *Tabla de Composición de Alimentos de Centroamérica* del INCAP (2.ª ed.), por 100 g, con `source = incap` y su código.
  - Se transcribe a mano desde el PDF; no se carga la tabla completa. La fuente se cita en el encabezado del CSV.
  - Cada alimento trae 1–3 porciones caseras (taza, unidad, cucharada).
- **~20 platos típicos** (gallo pinto, nacatamal, vigorón, indio viejo, quesillo, baho, sopa de mondongo…), con `source = custom`. Sus valores por 100 g se estiman a partir de una receta típica, hecha con ingredientes de la lista.
  - **El usuario los revisa antes de cargarlos** (*decisión del usuario*): primero se le entrega una tabla con cada plato, la receta supuesta y los valores resultantes. El CSV de platos entra en el repo solo cuando el usuario la aprueba.
  - Ese paso bloquea la carga de los platos, no el resto del trabajo.

### Qué queda en manos de quien construye

- El diseño visual exacto de la pestaña Comida, siguiendo `src/theme/tokens.ts`.
- Cuántos días trae por defecto la consulta de diario.
- Los nombres de los endpoints y DTOs, siempre que sigan el estilo de `records.py`.
- Cómo se ve la sincronización incremental del catálogo por dentro.

## Plan de implementación (alto nivel)

Después de aprobar este diseño, se guarda como `docs/superpowers/specs/2026-12-08-nutricion-design.md` y se escribe el plan detallado con la skill writing-plans. A grandes rasgos:

1. **Backend, dominio:** `app/domain/nutrition.py` + `tests/test_nutrition_calc.py` (valores conocidos de IOM, entreno/descanso, fases, overrides).
2. **Backend, modelos y API:** modelos, migración, DTOs, servicio y rutas, más `tests/test_api_nutrition.py` (acceso atleta/coach/ajeno = 404, idempotencia por `client_id`, borrado suave, `foods?since`).
3. **Datos:** CSV de ~150 alimentos INCAP + `seed_foods.py` + test de la semilla. Tabla de platos típicos con receta y valores → **revisión del usuario** → CSV de platos.
4. **Celular:** migración 6, tipos y endpoints, tipos nuevos en la cola y en `src/lib/unsent.ts`, lógica que se pueda probar en `src/lib/` con vitest (payloads, `name_norm`, totales), pestaña Comida, panel del coach.
5. **Entrega:** OTA por el canal `preview`, porque es solo JavaScript. No hace falta APK nuevo.

## Verificación

- **Local:** `pytest`, `ruff`, `alembic upgrade head && alembic check` en `services/api`; `vitest` y typecheck en `apps/mobile`. Es lo mismo que corre CI.
- **De punta a punta en el celular del usuario** (Galaxy S25+ por USB, o la APK preview con OTA):
  1. Completar el perfil corporal → aparecen las metas.
  2. Activar el modo avión → registrar "gallo pinto, 1 taza" → los totales se actualizan.
  3. Volver a tener red → la cola se vacía.
  4. En la cuenta del coach, la ficha del atleta muestra esa comida.
  5. El coach cambia la fase a definición → las metas del atleta bajan.
  6. Iniciar una sesión de entreno ese día → la meta pasa a "día de entreno".
