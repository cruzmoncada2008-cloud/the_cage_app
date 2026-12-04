import { describe, expect, it } from 'vitest';
import {
  NO_BACKOFF,
  compactSetReps,
  formatSetReps,
  parseBackoff,
  parseLoadInput,
  parseRepsRange,
  parseSetReps,
} from './loadInput';

describe('parseSetReps', () => {
  const dominadas = [[6, 6], [6, 6], [8, 8], [10, 10]];

  it('lee el esquema como lo escribe el coach, o como lista', () => {
    expect(parseSetReps('2x6+ 1x8 + 1x10')).toEqual(dominadas);
    expect(parseSetReps('2×6 + 1×8 + 1×10')).toEqual(dominadas);
    expect(parseSetReps('6, 6, 8, 10')).toEqual(dominadas);
    expect(parseSetReps('1x6-8 + 1x8-10')).toEqual([[6, 8], [8, 10]]);
    // Drop set: las bajadas son de la misma serie.
    expect(parseSetReps('2x10-12 + 1x10+10+10')).toEqual([[10, 12], [10, 12], [10, 10]]);
  });

  it('vacío es sin esquema; lo que no se entiende, null', () => {
    expect(parseSetReps('  ')).toEqual([]);
    expect(parseSetReps('1x10 + 1xAMRAP')).toBeNull();
    expect(parseSetReps('8-6')).toBeNull();
    expect(parseSetReps('21x5')).toBeNull();
  });

  it('formatea agrupando y vuelve a leer lo mismo', () => {
    expect(formatSetReps(dominadas as [number, number][])).toBe('2x6 + 1x8 + 1x10');
    expect(parseSetReps(formatSetReps([[6, 8], [8, 10]]))).toEqual([[6, 8], [8, 10]]);
    expect(compactSetReps(dominadas as [number, number][])).toBe('6·6·8·10');
  });
});

describe('parseLoadInput', () => {
  it('vacío es "empty", no un error', () => {
    expect(parseLoadInput('', 'kg')).toEqual({ kind: 'empty' });
    expect(parseLoadInput('   ', 'kg')).toEqual({ kind: 'empty' });
  });

  it('acepta coma decimal como los teclados en español', () => {
    expect(parseLoadInput('102,5', 'kg')).toEqual({ kind: 'kg', value: 102.5 });
  });

  it('acepta el espacio antes del símbolo de porcentaje', () => {
    expect(parseLoadInput('75 %', 'kg')).toEqual({ kind: 'percent', value: 75 });
    expect(parseLoadInput('75%', 'kg')).toEqual({ kind: 'percent', value: 75 });
  });

  it('respeta los límites 30 y 110 del porcentaje', () => {
    expect(parseLoadInput('30%', 'kg')).toEqual({ kind: 'percent', value: 30 });
    expect(parseLoadInput('110%', 'kg')).toEqual({ kind: 'percent', value: 110 });
    expect(parseLoadInput('29%', 'kg').kind).toBe('invalid');
    expect(parseLoadInput('111%', 'kg').kind).toBe('invalid');
  });

  it('un peso en libras se convierte a kg antes de salir', () => {
    // toKg(225, 'lb') = round((225 / 2.2046) * 100) / 100
    const result = parseLoadInput('225', 'lb');
    expect(result.kind).toBe('kg');
    if (result.kind === 'kg') {
      expect(result.value).toBeCloseTo(102.06, 1);
    }
  });

  it('el porcentaje NO depende de la unidad de pantalla', () => {
    expect(parseLoadInput('75%', 'lb')).toEqual({ kind: 'percent', value: 75 });
  });

  it('rechaza kilos en cero o negativos', () => {
    expect(parseLoadInput('0', 'kg').kind).toBe('invalid');
    expect(parseLoadInput('-10', 'kg').kind).toBe('invalid');
  });

  it('rechaza texto que no es un número', () => {
    expect(parseLoadInput('abc', 'kg').kind).toBe('invalid');
    expect(parseLoadInput('%', 'kg').kind).toBe('invalid');
  });
});

describe('parseRepsRange', () => {
  it('un número es un rango cerrado; con guion, un rango', () => {
    expect(parseRepsRange('5')).toEqual({ lo: 5, hi: 5 });
    expect(parseRepsRange('3-5')).toEqual({ lo: 3, hi: 5 });
    expect(parseRepsRange(' 3 – 5 ')).toEqual({ lo: 3, hi: 5 });
  });

  it('rechaza vacío, texto, cero y rangos al revés', () => {
    for (const raw of ['', 'abc', '0', '5-3', '1-2-3', '2.5']) {
      expect(parseRepsRange(raw)).toBeNull();
    }
  });
});

describe('parseBackoff', () => {
  it('todo vacío es "sin back-off"', () => {
    expect(parseBackoff('', ' ', '', 'kg')).toEqual(NO_BACKOFF);
  });

  it('entero, en % o en kilos', () => {
    expect(parseBackoff('3', '5', '75%', 'kg')).toEqual({
      backoffSets: 3,
      backoffReps: 5,
      backoffLoadKg: null,
      backoffLoadPercent: 75,
    });
    expect(parseBackoff('2', '3', '110', 'kg')).toMatchObject({ backoffLoadKg: 110 });
  });

  it('a medias es un error', () => {
    expect(parseBackoff('3', '5', '', 'kg')).toHaveProperty('error');
    expect(parseBackoff('3', '', '75%', 'kg')).toHaveProperty('error');
    expect(parseBackoff('3', '5', '20%', 'kg')).toHaveProperty('error');
  });
});
