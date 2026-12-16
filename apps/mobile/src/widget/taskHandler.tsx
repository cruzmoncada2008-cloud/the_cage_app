/**
 * Lo que corre cuando Android despierta al widget, con la app cerrada.
 *
 * Android lo llama al poner el widget, al cambiarlo de tamaño y cada 30
 * minutos (el mínimo que permite, `updatePeriodMillis` en app.json). En cada
 * llamada:
 *
 *   1. pinta al instante lo último que se guardó, para no dejarlo en blanco;
 *   2. pregunta al servidor (`GET /widget`) y, si contesta, vuelve a pintar.
 *
 * Sin red se queda con lo guardado, que es lo que la app escribió la última vez
 * que se abrió. Es el mismo principio que el resto de la app: nada espera a la
 * cobertura.
 *
 * Tocar el fondo del widget abre la app; eso lo resuelve Android (`OPEN_APP`)
 * y no pasa por aquí. Los − / + y el HECHO sí: llegan como `WIDGET_CLICK`
 * (ver `onClick`).
 */

import type { WidgetTaskHandler, WidgetTaskHandlerProps } from 'react-native-android-widget';

import { API_URL } from '@/api/client';
import { readRestTimerOn } from '@/db';
import { scheduleAlarm } from '@/features/workout/RestTimer';
import {
  type WidgetSnapshot,
  type WidgetTrainingApi,
  markFromDraft,
  mergeSnapshot,
  signedOutSnapshot,
  snapshotFromApp,
  snapshotFromServer,
  stepDraft,
} from '@/lib/widget';
import { logSet } from '@/stores/workout';
import { drain } from '@/sync/queue';
import { TODAY_WIDGET, renderTodayWidget } from '@/widget/TodayWidget';
import { clearWidgetToken, readSnapshot, readWidgetToken, saveSnapshot } from '@/widget/storage';
import { storedAppSession } from '@/widget/view';

/** Android corta las tareas de fondo largas: mejor rendirse antes. */
const TIMEOUT_MS = 10000;

export const widgetTaskHandler: WidgetTaskHandler = async (props) => {
  const { widgetAction, widgetInfo, renderWidget } = props;
  if (widgetInfo.widgetName !== TODAY_WIDGET) return;
  if (widgetAction === 'WIDGET_DELETED') return;
  if (widgetAction === 'WIDGET_CLICK') {
    await onClick(props);
    return;
  }

  const cached = (await readSnapshot()) ?? signedOutSnapshot();
  renderWidget(renderTodayWidget(cached, widgetInfo));

  // Cambiar el tamaño no cambia los datos.
  if (widgetAction === 'WIDGET_RESIZED') return;

  const fresh = await fromServer(cached);
  if (fresh !== null) renderWidget(renderTodayWidget(fresh, widgetInfo));
};

/** El resumen del servidor mezclado con lo guardado, o null si no se pudo. */
async function fromServer(cached: WidgetSnapshot): Promise<WidgetSnapshot | null> {
  // Sin sesión no hay a quién preguntar. El token lo crea la app al entrar.
  if (cached.state === 'signed_out') return null;
  const token = await readWidgetToken();
  if (token === null) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/api/v1/widget`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (res.status === 401) {
      // Otro teléfono generó un token nuevo, o se revocó. La app pedirá otro
      // la próxima vez que se abra; mientras, se queda con lo guardado.
      await clearWidgetToken();
      return null;
    }
    // 402 (pago vencido), 403 (contraseña provisional), 5xx: lo guardado vale más
    // que un aviso que el widget no tiene espacio para explicar.
    if (!res.ok) return null;

    const body = (await res.json()) as { training: WidgetTrainingApi | null };
    // Se vuelve a leer: la app pudo escribir mientras esperábamos la red, y su
    // progreso es más nuevo que el que había al empezar.
    const latest = (await readSnapshot()) ?? cached;
    const merged = mergeSnapshot(latest, snapshotFromServer(body.training));
    await saveSnapshot(merged);
    return merged;
  } catch {
    // Sin red o sin tiempo: no es un error, es el sótano.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Los − / + del borrador. */
const STEPS = {
  WEIGHT_DOWN: ['weight', -1],
  WEIGHT_UP: ['weight', 1],
  REPS_DOWN: ['reps', -1],
  REPS_UP: ['reps', 1],
} as const;

/**
 * Un toque a la vez. Dos HECHO seguidos antes de repintar registrarían dos
 * veces la misma serie; el segundo se ignora y el repintado lo deja al día.
 */
let busy = false;

async function onClick({
  clickAction,
  clickActionData,
  widgetInfo,
  renderWidget,
}: WidgetTaskHandlerProps): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const snap = await readSnapshot();
    if (snap === null) return;
    const draw = (s: WidgetSnapshot) => renderWidget(renderTodayWidget(s, widgetInfo));

    const focus = snap.focus ?? null;
    const draft = snap.draft ?? null;
    // El toque lleva la serie que se veía. Si ya no es la que toca (la app la
    // marcó mientras tanto), se ignora: registraría lo que no se ve.
    const ok =
      focus !== null &&
      draft !== null &&
      draft.exerciseId === focus.exerciseId &&
      draft.index === focus.index &&
      clickActionData?.exerciseId === focus.exerciseId &&
      Number(clickActionData?.index) === focus.index;
    if (!ok) {
      draw(snap);
      return;
    }

    if (clickAction !== undefined && clickAction in STEPS) {
      const [field, dir] = STEPS[clickAction as keyof typeof STEPS];
      const next = { ...snap, draft: stepDraft(draft, field, dir) };
      await saveSnapshot(next);
      draw(next);
      return;
    }

    if (clickAction !== 'MARK_DONE' || focus.needsApp) return;

    await logSet(focus.sessionId, focus.exerciseId, focus.index, markFromDraft(draft));
    if (await readRestTimerOn()) await scheduleAlarm(focus.restSeconds).catch(() => null);

    // La siguiente serie, con su propio borrador.
    const stored = await storedAppSession(focus.sessionId);
    const next =
      stored === null
        ? snap
        : mergeSnapshot(snap, snapshotFromApp({ session: stored.app, next: null, finished: false }));
    await saveSnapshot(next);
    draw(next);

    // Subirlo ya si hay red. Si no, queda en la cola y lo sube la app.
    await drain().catch(() => null);
  } finally {
    busy = false;
  }
}
