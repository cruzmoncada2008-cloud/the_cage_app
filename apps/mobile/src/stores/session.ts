/**
 * Preferencias del usuario (unidad, agresividad y descanso), con write-through a SQLite.
 */

import { create } from 'zustand';
import { Aggressiveness } from '@cage/engine';
import {
  readAggressiveness,
  readRestSeconds,
  readRestTimerOn,
  readUnit,
  resetSession,
  writeSetting,
} from '@/db';
import type { Unit } from '@/lib/units';

interface SessionState {
  ready: boolean;
  unit: Unit;
  aggressiveness: Aggressiveness;
  /** Descanso entre series que eligió el atleta, en segundos. null = el del plan. */
  restSeconds: number | null;
  /** Si el cronómetro de descanso salta al marcar un set. */
  restTimer: boolean;

  hydrate: () => Promise<void>;
  setUnit: (unit: Unit) => Promise<void>;
  setAggressiveness: (a: Aggressiveness) => Promise<void>;
  setRestSeconds: (seconds: number | null) => Promise<void>;
  setRestTimer: (on: boolean) => Promise<void>;
  /** Borra la sesión en curso. Solo para desarrollo. */
  clearSession: () => Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  ready: false,
  unit: 'kg',
  aggressiveness: 'Media',
  restSeconds: null,
  restTimer: true,

  hydrate: async () => {
    const [unit, aggressiveness, restSeconds, restTimer] = await Promise.all([
      readUnit(),
      readAggressiveness(),
      readRestSeconds(),
      readRestTimerOn(),
    ]);
    set({ unit, aggressiveness, restSeconds, restTimer, ready: true });
  },

  setRestTimer: async (restTimer) => {
    set({ restTimer });
    await writeSetting('rest_timer', restTimer ? 'on' : 'off');
  },

  setRestSeconds: async (restSeconds) => {
    set({ restSeconds });
    await writeSetting('rest_seconds', restSeconds === null ? '' : String(restSeconds));
  },

  setUnit: async (unit) => {
    set({ unit });
    await writeSetting('unit', unit);
  },

  setAggressiveness: async (aggressiveness) => {
    set({ aggressiveness });
    await writeSetting('aggressiveness', aggressiveness);
  },

  clearSession: async () => {
    await resetSession();
  },
}));
