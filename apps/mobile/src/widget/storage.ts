/**
 * Lo que el widget recuerda entre una actualización y otra.
 *
 * En SecureStore y no en SQLite: el widget se despierta en segundo plano, a
 * veces sin que la app se haya abierto en horas, y abrir la base exigiría
 * correr sus migraciones desde ahí. SecureStore no necesita preparación.
 *
 * - El **token del widget** sí es un secreto (lee el resumen del día), así que
 *   está donde debe.
 * - El **último resumen** no lo es, pero es pequeño y así todo está en un sitio.
 */

import * as SecureStore from 'expo-secure-store';

import type { WidgetSnapshot } from '@/lib/widget';

const SNAPSHOT_KEY = 'cage.widget.snapshot';
const TOKEN_KEY = 'cage.widget.token';

export async function readSnapshot(): Promise<WidgetSnapshot | null> {
  try {
    const raw = await SecureStore.getItemAsync(SNAPSHOT_KEY);
    return raw === null ? null : (JSON.parse(raw) as WidgetSnapshot);
  } catch {
    // Un valor corrupto no puede dejar el widget en blanco: se trata como vacío.
    return null;
  }
}

export async function saveSnapshot(snapshot: WidgetSnapshot): Promise<void> {
  await SecureStore.setItemAsync(SNAPSHOT_KEY, JSON.stringify(snapshot));
}

export async function readWidgetToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveWidgetToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function clearWidgetToken(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
}
