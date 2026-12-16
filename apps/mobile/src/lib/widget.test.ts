import { describe, expect, it } from 'vitest';

import { applyMark } from './marks';
import {
  type AppSession,
  type Draft,
  type WidgetExercise,
  type WidgetSet,
  firstPendingSet,
  focusOf,
  initialDraft,
  keepDraft,
  markFromDraft,
  mergeSnapshot,
  stepDraft,
  signedOutSnapshot,
  snapshotFromApp,
  snapshotFromServer,
  widgetText,
} from './widget';

const T0 = new Date('2026-12-15T12:00:00Z');
const T1 = new Date('2026-12-15T12:30:00Z');

function session(over: Partial<AppSession> = {}): AppSession {
  return {
    weekNumber: 3,
    dayNumber: 2,
    dayLabel: 'Push A',
    isDeload: false,
    sets: [
      { done: true, skipped: false },
      { done: false, skipped: true },
      { done: false, skipped: false },
      { done: false, skipped: false },
    ],
    ...over,
  };
}

const training = {
  mesocycle: 'Fuerza base',
  totalWeeks: 7,
  weekNumber: 3,
  dayNumber: 2,
  dayName: 'Push A',
  deload: false,
  inProgress: false,
};

describe('snapshotFromApp', () => {
  it('con sesión abierta cuenta los saltados como hechos, igual que la pantalla', () => {
    const s = snapshotFromApp({ session: session(), next: null, finished: false }, T0);
    expect(s.state).toBe('in_progress');
    expect(s.progress).toEqual({ done: 2, total: 4 });
    expect(s.dayName).toBe('Push A');
  });

  it('sin sesión usa el día que toca', () => {
    const s = snapshotFromApp(
      { session: null, next: { weekNumber: 4, dayNumber: 1, dayName: null }, finished: false },
      T0,
    );
    expect(s).toMatchObject({ state: 'next', weekNumber: 4, dayNumber: 1, deload: null, progress: null });
  });

  it('distingue bloque terminado de sin bloque', () => {
    expect(snapshotFromApp({ session: null, next: null, finished: true }, T0).state).toBe('finished');
    expect(snapshotFromApp({ session: null, next: null, finished: false }, T0).state).toBe('none');
  });

  it('descarta un dayLabel que solo repite "Día N"', () => {
    const s = snapshotFromApp({ session: session({ dayLabel: 'Día 2' }), next: null, finished: false }, T0);
    expect(s.dayName).toBeNull();
    expect(widgetText(s).title).toBe('Día 2');
  });
});

describe('snapshotFromServer', () => {
  it('sin entreno es "none"', () => {
    expect(snapshotFromServer(null, T0).state).toBe('none');
  });

  it('copia bloque, semanas y deload', () => {
    const s = snapshotFromServer({ ...training, deload: true, inProgress: true }, T0);
    expect(s).toMatchObject({ state: 'in_progress', mesocycle: 'Fuerza base', totalWeeks: 7, deload: true });
  });
});

describe('mergeSnapshot', () => {
  it('la app conserva el nombre del bloque que dio el servidor para el mismo día', () => {
    const server = snapshotFromServer(training, T0);
    const app = snapshotFromApp({ session: session(), next: null, finished: false }, T1);
    const merged = mergeSnapshot(server, app);
    expect(merged).toMatchObject({ mesocycle: 'Fuerza base', totalWeeks: 7, progress: { done: 2, total: 4 } });
    expect(merged.updatedAt).toBe(T1.toISOString());
  });

  it('el servidor conserva el progreso que solo sabe la app', () => {
    const app = snapshotFromApp({ session: session(), next: null, finished: false }, T0);
    const server = snapshotFromServer({ ...training, inProgress: true }, T1);
    expect(mergeSnapshot(app, server).progress).toEqual({ done: 2, total: 4 });
  });

  it('el deload desconocido del día siguiente se toma del servidor', () => {
    const server = snapshotFromServer({ ...training, weekNumber: 4, dayNumber: 1, deload: true }, T0);
    const app = snapshotFromApp(
      { session: null, next: { weekNumber: 4, dayNumber: 1, dayName: null }, finished: false },
      T1,
    );
    expect(mergeSnapshot(server, app).deload).toBe(true);
  });

  it('al avanzar de día se queda el bloque pero no el deload ni el progreso', () => {
    const before = mergeSnapshot(
      snapshotFromServer({ ...training, deload: true, inProgress: true }, T0),
      snapshotFromApp({ session: session(), next: null, finished: false }, T0),
    );
    const after = mergeSnapshot(
      before,
      snapshotFromApp({ session: null, next: { weekNumber: 3, dayNumber: 3, dayName: null }, finished: false }, T1),
    );
    expect(after).toMatchObject({ mesocycle: 'Fuerza base', deload: null, progress: null, dayNumber: 3 });
  });

  it('si la semana retrocede empezó otro bloque: se olvida el nombre viejo', () => {
    const old = snapshotFromServer({ ...training, weekNumber: 7, dayNumber: 3 }, T0);
    const fresh = snapshotFromApp(
      { session: null, next: { weekNumber: 1, dayNumber: 1, dayName: null }, finished: false },
      T1,
    );
    expect(mergeSnapshot(old, fresh).mesocycle).toBeNull();
  });

  it('"none" del servidor no borra un "finished" de la app', () => {
    const finished = snapshotFromApp({ session: null, next: null, finished: true }, T0);
    expect(mergeSnapshot(finished, snapshotFromServer(null, T1)).state).toBe('finished');
  });
});

describe('widgetText', () => {
  it('sesión en curso', () => {
    const s = mergeSnapshot(
      snapshotFromServer({ ...training, inProgress: true }, T0),
      snapshotFromApp({ session: session({ isDeload: true }), next: null, finished: false }, T0),
    );
    expect(widgetText(s)).toEqual({
      label: 'EN CURSO',
      block: 'Fuerza base',
      title: 'Día 2 · Push A',
      subtitle: 'Semana 3 de 7',
      progressText: '2/4 sets',
      progressRatio: 0.5,
      deload: true,
      controls: null,
    });
  });

  it('siguiente día sin nombre de bloque', () => {
    const s = snapshotFromApp(
      { session: null, next: { weekNumber: 4, dayNumber: 1, dayName: 'Pull' }, finished: false },
      T0,
    );
    expect(widgetText(s)).toMatchObject({ label: 'SIGUIENTE', block: null, title: 'Día 1 · Pull', subtitle: 'Semana 4', progressText: null });
  });

  it('sin sesión iniciada', () => {
    expect(widgetText(signedOutSnapshot(T0)).title).toBe('Entra como atleta');
  });
});

// ── La serie que toca y su borrador ──────────────────────────────────────────

function wset(index: number, over: Partial<WidgetSet> = {}): WidgetSet {
  return {
    index,
    backoff: false,
    targetWeightKg: null,
    targetReps: null,
    repLo: 6,
    repHi: 8,
    done: false,
    skipReason: null,
    loggedWeightKg: null,
    loggedReps: null,
    ...over,
  };
}

function wexercise(over: Partial<WidgetExercise> = {}): WidgetExercise {
  return {
    id: 'press',
    name: 'Press banca',
    restSeconds: 180,
    targetRir: 2,
    repLo: 6,
    repHi: 8,
    technique: false,
    lastWeightKg: 80,
    sets: [wset(0), wset(1), wset(2), wset(3)],
    ...over,
  };
}

describe('firstPendingSet', () => {
  it('salta lo hecho y lo saltado con motivo', () => {
    const ex = [
      wexercise({ id: 'a', sets: [wset(0, { done: true }), wset(1, { skipReason: 'dolor' })] }),
      wexercise({ id: 'b', sets: [wset(0, { done: true }), wset(1)] }),
    ];
    const found = firstPendingSet(ex);
    expect(found?.exercise.id).toBe('b');
    expect(found?.set.index).toBe(1);
  });

  it('null con todo hecho', () => {
    expect(firstPendingSet([wexercise({ sets: [wset(0, { done: true })] })])).toBeNull();
  });
});

describe('initialDraft', () => {
  it('copia la serie anterior de hoy', () => {
    const ex = wexercise({
      sets: [wset(0, { done: true, loggedWeightKg: 84, loggedReps: '7' }), wset(1)],
    });
    const d = initialDraft(ex, ex.sets[1]!, 'lb');
    // 84 kg = 185.2 lb, al paso de 5 lb: 185.
    expect(d).toMatchObject({ exerciseId: 'press', index: 1, reps: 7, unit: 'lb' });
    expect(Math.round(d.weightKg * 2.2046)).toBe(185);
  });

  it('sin serie anterior, lo pautado', () => {
    const ex = wexercise({ sets: [wset(0, { targetWeightKg: 100, targetReps: 5 })] });
    expect(initialDraft(ex, ex.sets[0]!, 'kg')).toMatchObject({ weightKg: 100, reps: 5 });
  });

  it('sin pautar, lo de la vez anterior y el tope del rango', () => {
    const ex = wexercise({ lastWeightKg: 81 });
    expect(initialDraft(ex, ex.sets[0]!, 'kg')).toMatchObject({ weightKg: 80, reps: 8 });
  });

  it('sin nada, 0', () => {
    const ex = wexercise({ lastWeightKg: null });
    expect(initialDraft(ex, ex.sets[0]!, 'kg').weightKg).toBe(0);
  });

  it('una serie saltada no cuenta como anterior', () => {
    const ex = wexercise({
      lastWeightKg: 60,
      sets: [wset(0, { skipReason: 'dolor', loggedWeightKg: 100 }), wset(1)],
    });
    expect(initialDraft(ex, ex.sets[1]!, 'kg').weightKg).toBe(60);
  });
});

describe('stepDraft', () => {
  const base: Draft = { exerciseId: 'press', index: 0, weightKg: 0, reps: 1, unit: 'kg' };

  it('pasos de 2.5 kg y de 5 lb', () => {
    expect(stepDraft({ ...base, weightKg: 80 }, 'weight', 1).weightKg).toBe(82.5);
    const lb = stepDraft({ ...base, unit: 'lb', weightKg: 83.91 }, 'weight', 1);
    expect(Math.round(lb.weightKg * 2.2046)).toBe(190);
  });

  it('nunca baja de 0 kg ni de 1 rep', () => {
    expect(stepDraft(base, 'weight', -1).weightKg).toBe(0);
    expect(stepDraft(base, 'reps', -1).reps).toBe(1);
    expect(stepDraft(base, 'reps', 1).reps).toBe(2);
  });
});

describe('markFromDraft', () => {
  it('registra lo del borrador como hecho', () => {
    const m = markFromDraft({ exerciseId: 'x', index: 0, weightKg: 80, reps: 8, unit: 'kg' }, T0);
    expect(m).toEqual({
      done: true,
      weightKg: 80,
      reps: '8',
      rpe: null,
      subSets: null,
      loadNote: null,
      skipReason: null,
      loggedAt: T0.toISOString(),
    });
  });

  it('peso 0 es sin peso', () => {
    expect(markFromDraft({ exerciseId: 'x', index: 0, weightKg: 0, reps: 10, unit: 'kg' }).weightKg).toBeNull();
  });
});

describe('focusOf', () => {
  it('textos de la serie y descanso de Ajustes', () => {
    const r = focusOf([wexercise()], 's1', 'kg', 120);
    expect(r?.focus).toMatchObject({
      sessionId: 's1',
      exerciseName: 'Press banca',
      setText: 'Set 1 de 4',
      targetText: '6-8 reps · RIR 2',
      restSeconds: 120,
      needsApp: false,
    });
  });

  it('el último set con técnica se termina en la app', () => {
    const ex = wexercise({ technique: true, sets: [wset(0, { done: true }), wset(1)] });
    expect(focusOf([ex], 's1', 'kg', null)?.focus.needsApp).toBe(true);
  });
});

describe('controles del widget', () => {
  function inProgress(focus: ReturnType<typeof focusOf>) {
    return snapshotFromApp({ session: session({ focus }), next: null, finished: false }, T0);
  }

  it('pinta la serie, el peso y las reps', () => {
    const t = widgetText(inProgress(focusOf([wexercise()], 's1', 'kg', null)));
    expect(t).toMatchObject({
      title: 'Press banca',
      subtitle: 'Set 1 de 4 · 6-8 reps · RIR 2',
      controls: { weightText: '80 kg', repsText: '8 reps', target: { exerciseId: 'press', index: 0 } },
    });
  });

  it('el borrador tocado sobrevive a un repintado de la app en la misma serie', () => {
    const first = inProgress(focusOf([wexercise()], 's1', 'kg', null));
    const touched = { ...first, draft: stepDraft(first.draft!, 'weight', 1) };
    const again = mergeSnapshot(touched, inProgress(focusOf([wexercise()], 's1', 'kg', null)));
    expect(again.draft?.weightKg).toBe(82.5);
  });

  it('al cambiar de serie, borrador nuevo', () => {
    const prev: Draft = { exerciseId: 'press', index: 0, weightKg: 100, reps: 3, unit: 'kg' };
    const next: Draft = { ...prev, index: 1, weightKg: 80 };
    expect(keepDraft(prev, next)).toBe(next);
  });

  it('lo del servidor no borra la serie que conoce la app', () => {
    const app = inProgress(focusOf([wexercise()], 's1', 'kg', null));
    const merged = mergeSnapshot(app, snapshotFromServer({ ...training, inProgress: true }, T1));
    expect(merged.focus?.exerciseId).toBe('press');
    expect(widgetText(merged).controls).not.toBeNull();
  });

  it('todo hecho: ciérralo en la app', () => {
    const t = widgetText(inProgress(null));
    expect(t.subtitle).toBe('Todo hecho · ciérralo en la app');
    expect(t.controls).toBeNull();
  });
});

describe('applyMark', () => {
  it('marca solo ese set en la copia guardada', () => {
    const plain = { done: false, loggedWeightKg: null, loggedReps: null, loggedRpe: null };
    const s = {
      id: 's1',
      exercises: [{ id: 'press', sets: [{ index: 0, ...plain }, { index: 1, ...plain }] }],
    } as unknown as Parameters<typeof applyMark>[0];
    const out = applyMark(s, 'press', 1, markFromDraft({ exerciseId: 'press', index: 1, weightKg: 80, reps: 8, unit: 'kg' }, T0));
    const sets = out.exercises[0]!.sets;
    expect(sets[0]!.done).toBe(false);
    expect(sets[1]).toMatchObject({ done: true, loggedWeightKg: 80, loggedReps: '8' });
  });
});
