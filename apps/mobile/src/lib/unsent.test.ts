import { describe, expect, it } from 'vitest';
import { unsentFor } from './unsent';

const set = (index: number, done: boolean) => ({
  clientId: `c${index}${done}`,
  sessionExerciseId: 'e1',
  index,
  weightKg: 100,
  reps: '5',
  rpe: null,
  subSets: null,
  done,
  loggedAt: null,
});

describe('unsentFor', () => {
  it('rehace sets, feedback y cierre de la sesión pedida; el último envío gana', () => {
    const u = unsentFor(
      [
        { kind: 'sets', payload: { sessionId: 's1', sets: [set(0, true)] } },
        { kind: 'sets', payload: { sessionId: 's1', sets: [set(1, true)] } },
        { kind: 'sets', payload: { sessionId: 's1', sets: [set(0, false)] } },
        { kind: 'sets', payload: { sessionId: 'otra', sets: [set(2, true)] } },
        { kind: 'feedback', payload: { sessionId: 's1', body: { sessionExerciseId: 'e1' } } },
        { kind: 'complete', payload: { sessionId: 's1' } },
      ],
      's1',
    );
    expect(Object.keys(u.sets).sort()).toEqual(['e1:0', 'e1:1']);
    expect(u.sets['e1:0']?.done).toBe(false);
    expect(u.feedback).toEqual({ e1: true });
    expect(u.completed).toBe(true);
    expect(unsentFor([{ kind: 'complete', payload: { sessionId: 's1' } }], 's2').completed).toBe(false);
  });
});

describe('unsentFor con comidas en la cola', () => {
  it('las comidas y los pesos no cuentan como nada de la sesión', () => {
    const u = unsentFor(
      [
        { kind: 'meal_upsert', payload: { athleteId: 'a', body: { clientId: 'm1' } } },
        { kind: 'meal_delete', payload: { athleteId: 'a', clientId: 'm2' } },
        { kind: 'weight', payload: { athleteId: 'a', body: { clientId: 'w1' } } },
      ],
      's1',
    );
    expect(u).toEqual({ sets: {}, feedback: {}, completed: false });
  });
});
