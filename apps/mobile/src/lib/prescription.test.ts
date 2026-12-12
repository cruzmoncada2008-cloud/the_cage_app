import { describe, expect, it } from 'vitest';

import { setLabel } from './prescription';

const sets = (...backoff: boolean[]) => backoff.map((b, index) => ({ index, backoff: b }));

describe('setLabel', () => {
  it('sin back-offs numera las series', () => {
    expect(setLabel(sets(false, false, false), 1)).toBe('Set 2 de 3');
  });
  it('1 top set + 3 back-offs', () => {
    const s = sets(false, true, true, true);
    expect(setLabel(s, 0)).toBe('Top set');
    expect(setLabel(s, 2)).toBe('Back-off 2 de 3');
  });
  it('varios top sets se numeran', () => {
    expect(setLabel(sets(false, false, true), 1)).toBe('Top set 2 de 2');
  });
});
