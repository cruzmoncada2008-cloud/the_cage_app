/**
 * Health Connect (Android): el último peso (de una báscula conectada,
 * Samsung Health, etc.) y los pasos de hoy. Solo lectura.
 *
 * Nada aquí es imprescindible: si el teléfono no tiene Health Connect, no da
 * permiso o falla, las funciones devuelven null y la pantalla no ofrece nada.
 */

import { Platform } from 'react-native';
import {
  SdkAvailabilityStatus,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  readRecords,
  requestPermission,
} from 'react-native-health-connect';

const PERMISSIONS = [
  { accessType: 'read', recordType: 'Weight' },
  { accessType: 'read', recordType: 'Steps' },
] as const;

/** ¿Hay Health Connect en este teléfono? */
export async function healthAvailable(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    return (await getSdkStatus()) === SdkAvailabilityStatus.SDK_AVAILABLE && (await initialize());
  } catch {
    return false;
  }
}

/** Pide permiso (solo la primera vez muestra el diálogo). true si lo dio. */
export async function connectHealth(): Promise<boolean> {
  if (!(await healthAvailable())) return false;
  try {
    const granted = await requestPermission([...PERMISSIONS]);
    return granted.some((p) => p.recordType === 'Weight' || p.recordType === 'Steps');
  } catch {
    return false;
  }
}

/** ¿Ya dio permiso antes? Para no mostrar el diálogo sin que lo pida. */
export async function healthConnected(): Promise<boolean> {
  if (!(await healthAvailable())) return false;
  try {
    return (await getGrantedPermissions()).length > 0;
  } catch {
    return false;
  }
}

const DAY_MS = 86_400_000;

/** El peso más reciente de los últimos 30 días, o null. */
export async function latestHealthWeight(): Promise<{ kg: number; day: Date } | null> {
  try {
    const now = new Date();
    const { records } = await readRecords('Weight', {
      timeRangeFilter: {
        operator: 'between',
        startTime: new Date(now.getTime() - 30 * DAY_MS).toISOString(),
        endTime: now.toISOString(),
      },
      ascendingOrder: false,
      pageSize: 1,
    });
    const last = records[0];
    if (!last) return null;
    return { kg: Math.round(last.weight.inKilograms * 10) / 10, day: new Date(last.time) };
  } catch {
    return null;
  }
}

/**
 * Los pasos de hoy (desde la medianoche local). Se suman con
 * `aggregateRecord`: si el reloj y el teléfono cuentan los mismos pasos,
 * Health Connect no los cuenta dos veces.
 */
export async function stepsToday(): Promise<number | null> {
  try {
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const r = await aggregateRecord({
      recordType: 'Steps',
      timeRangeFilter: {
        operator: 'between',
        startTime: midnight.toISOString(),
        endTime: now.toISOString(),
      },
    });
    return r.COUNT_TOTAL;
  } catch {
    return null;
  }
}
