/**
 * Preferencias del usuario (unidad, agresividad y descanso), con write-through a SQLite.
 */

import { create } from 'zustand';
import { Aggressiveness } from '@cage/engine';
import { readAggressiveness, readRestSeconds, readUnit, resetSession, writeSetting } from '@/db';
import type { Unit } from '@/lib/units';

interface SessionState {
  ready: boolean;
  unit: Unit;
  aggressiveness: Aggressiveness;
  /** Descanso entre series que eligió el atleta, en segundos. null = el del plan. */
  restSeconds: number | null;

  hydrate: () => Promise<void>;
  setUnit: (unit: Unit) => Promise<void>;
  setAggressiveness: (a: Aggressiveness) => Promise<void>;
  setRestSeconds: (seconds: number | null) => Promise<void>;
  /** Borra la sesión en curso. Solo para desarrollo. */
  clearSession: () => Promise<void>;
}

export const useSession = create<SessionState>((set) => ({
  ready: false,
  unit: 'kg',
  aggressiveness: 'Media',
  restSeconds: null,

  hydrate: async () => {
    const [unit, aggressiveness, restSeconds] = await Promise.all([
      readUnit(),
      readAggressiveness(),
      readRestSeconds(),
    ]);
    set({ unit, aggressiveness, restSeconds, ready: true });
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
