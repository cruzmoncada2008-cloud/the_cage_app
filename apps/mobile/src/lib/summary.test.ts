import { describe, expect, it } from 'vitest';
import { formatMinutes, sessionSummary } from './summary';

const set = (over: Partial<Parameters<typeof sessionSummary>[0][0]['sets'][0]> = {}) => ({
  done: true,
  targetWeightKg: null,
  targetReps: null,
  loggedWeightKg: 100,
  loggedReps: '5',
  loggedAt: '2026-11-26T18:10:00Z',
  ...over,
});

describe('sessionSummary', () => {
  it('suma tonelaje de todo, cuenta series por músculo sin básicos y estima la duración', () => {
    const s = sessionSummary(
      [
        { muscle: 'BASICOS', sets: [set(), set({ loggedAt: '2026-11-26T18:20:00Z' })] },
        {
          muscle: 'CHEST',
          sets: [
            set({ loggedWeightKg: 20, loggedReps: '10', loggedAt: '2026-11-26T19:05:00Z' }),
            // No hecho (o saltado): ni tonelaje ni serie.
            set({ done: false, loggedAt: '2026-11-26T19:30:00Z' }),
          ],
        },
      ],
      '2026-11-26T18:00:00Z',
    );
    expect(s.tonnageKg).toBe(100 * 5 * 2 + 20 * 10);
    expect(s.muscles).toEqual([{ muscle: 'CHEST', sets: 1 }]);
    // Abrió 10 min antes del primer set: cuenta desde la apertura hasta el último set.
    expect(s.minutes).toBe(65);
  });

  it('un set con el peso escrito como texto cuenta como serie pero no suma tonelaje', () => {
    const s = sessionSummary(
      [{ muscle: 'BACK', sets: [set({ loggedWeightKg: null, targetWeightKg: 40, loggedLoadNote: 'banda verde' })] }],
      null,
    );
    expect(s.tonnageKg).toBe(0);
    expect(s.muscles).toEqual([{ muscle: 'BACK', sets: 1 }]);
  });

  it('si el día se abrió mucho antes, cuenta desde el primer set', () => {
    const s = sessionSummary([{ muscle: 'BACK', sets: [set(), set({ loggedAt: '2026-11-26T18:40:00Z' })] }], '2026-11-25T09:00:00Z');
    expect(s.minutes).toBe(30);
  });

  it('sin horas no inventa duración', () => {
    expect(sessionSummary([{ muscle: 'BACK', sets: [set({ loggedAt: null })] }], null).minutes).toBeNull();
  });

  it('formatea los minutos', () => {
    expect(formatMinutes(48)).toBe('48 min');
    expect(formatMinutes(65)).toBe('1 h 05 min');
  });
});
