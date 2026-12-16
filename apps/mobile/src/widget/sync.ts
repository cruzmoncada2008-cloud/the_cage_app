/**
 * Lo que la app le cuenta al widget mientras está abierta.
 *
 * - Al entrar un atleta, pide su token de widget si este teléfono no tiene uno.
 * - Cada vez que cambia la sesión de hoy (cargar, abrir el día, marcar un set),
 *   guarda el resumen y repinta los widgets puestos. Así el widget está al día
 *   aunque no haya red, que es justo cuando el servidor no puede ayudarle.
 * - Al salir, lo revoca y deja el widget en "Entra como atleta".
 *
 * Todo esto es solo Android: en iOS cada función no hace nada.
 *
 * Un token por atleta: si el mismo atleta entra en dos teléfonos, el segundo
 * invalida el widget del primero, que pide otro la próxima vez que se abra la
 * app. Es el precio de que el servidor guarde un solo hash.
 */

import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { requestWidgetUpdate } from 'react-native-android-widget';

import { createWidgetToken, revokeWidgetToken } from '@/api/endpoints';
import { type WidgetSnapshot, mergeSnapshot, signedOutSnapshot, snapshotFromApp } from '@/lib/widget';
import { useWorkout } from '@/stores/workout';
import { TODAY_WIDGET, renderTodayWidget } from '@/widget/TodayWidget';
import { appSessionOf } from '@/widget/view';
import {
  clearWidgetToken,
  readSnapshot,
  readWidgetToken,
  saveSnapshot,
  saveWidgetToken,
} from '@/widget/storage';

const ANDROID = Platform.OS === 'android';

/** Marcar sets seguidos no repinta el widget por cada uno. */
const DEBOUNCE_MS = 800;

/** Guarda el resumen (mezclado con lo que había) y repinta. */
export async function pushToWidget(snapshot: WidgetSnapshot, merge = true): Promise<void> {
  if (!ANDROID) return;
  try {
    const next = merge ? mergeSnapshot(await readSnapshot(), snapshot) : snapshot;
    await saveSnapshot(next);
    await requestWidgetUpdate({
      widgetName: TODAY_WIDGET,
      renderWidget: (info) => renderTodayWidget(next, info),
    });
  } catch (error) {
    // El widget nunca puede romper el entreno.
    console.warn('[cage] no se pudo actualizar el widget:', error);
  }
}

/** Pide el token del widget si este teléfono no tiene. Silencioso si falla. */
export async function ensureWidgetToken(): Promise<void> {
  if (!ANDROID) return;
  try {
    if ((await readWidgetToken()) !== null) return;
    const { token } = await createWidgetToken();
    await saveWidgetToken(token);
  } catch {
    // Sin red, o un servidor sin `/widget` todavía: se reintenta al volver a
    // abrir la app. Mientras, el widget vive de lo que le manda la app.
  }
}

/**
 * Olvida el widget de esta cuenta. Con `revoke`, apaga también el token en el
 * servidor; hay que llamarlo ANTES de cerrar sesión, mientras hay token de acceso.
 */
export async function forgetWidget({ revoke }: { revoke: boolean }): Promise<void> {
  if (!ANDROID) return;
  if (revoke && (await readWidgetToken()) !== null) {
    try {
      await revokeWidgetToken();
    } catch {
      // Sin red no se puede revocar: se borra en local igual. El token solo lee.
    }
  }
  await clearWidgetToken().catch(() => {});
  await pushToWidget(signedOutSnapshot(), false);
}

/** El resumen que corresponde al estado actual del store de la sesión de hoy. */
async function snapshotOfWorkout(): Promise<WidgetSnapshot | null> {
  const { session, next, finished, marks, error, savedOffline } = useWorkout.getState();

  // Sin red y sin nada guardado no se sabe qué toca: mejor dejar lo anterior
  // que decirle al atleta que no tiene entreno.
  if (session === null && next === null && (error !== null || savedOffline)) return null;

  return snapshotFromApp({
    session: session === null ? null : await appSessionOf(session, marks),
    next,
    finished,
  });
}

/**
 * Mantiene el widget al día mientras la app está abierta. Va en el layout raíz.
 *
 * `role` es el de la cuenta: `undefined` mientras no se ha mirado SecureStore
 * (no se toca nada: sería borrar el token en cada arranque), `null` sin
 * sesión. El coach también carga sesiones —las de sus atletas— y esas no son
 * "su entreno de hoy".
 */
export function useWidgetSync(role: string | null | undefined): void {
  useEffect(() => {
    if (!ANDROID || role === undefined) return;
    if (role !== 'athlete') {
      // Sin sesión, o un coach en este teléfono: el widget no tiene qué mostrar.
      void forgetWidget({ revoke: false });
      return;
    }

    void ensureWidgetToken();

    // Hasta que no termina la primera carga, el store está vacío y eso no
    // significa "sin entreno".
    let loaded = !useWorkout.getState().loading && useWorkout.getState().session !== null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void snapshotOfWorkout()
          .then((snapshot) => (snapshot === null ? undefined : pushToWidget(snapshot)))
          .catch((error: unknown) => console.warn('[cage] no se pudo actualizar el widget:', error));
      }, DEBOUNCE_MS);
    };

    if (loaded) schedule();

    const unsubscribe = useWorkout.subscribe((state, prev) => {
      if (state.loading) return;
      if (prev.loading) loaded = true;
      if (!loaded) return;
      if (
        state.session !== prev.session ||
        state.next !== prev.next ||
        state.finished !== prev.finished ||
        state.marks !== prev.marks ||
        state.savedOffline !== prev.savedOffline ||
        prev.loading
      ) {
        schedule();
      }
    });

    // Lo marcado desde el widget con la app en segundo plano: al volver, se
    // recarga. `load()` pinta también lo que siga en la cola sin subir.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && loaded) void useWorkout.getState().load();
    });

    return () => {
      unsubscribe();
      appState.remove();
      if (timer !== null) clearTimeout(timer);
    };
  }, [role]);
}
