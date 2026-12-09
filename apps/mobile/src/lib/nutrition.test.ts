import { describe, expect, it } from 'vitest';
import {
  type LocalMeal,
  ageOn,
  bmi,
  bmiLabel,
  copyMeal,
  daysToCsv,
  fastElapsed,
  mergeEntries,
  pendingTracking,
  portionCount,
  recipePer100,
  datePartsToIso,
  isStoreCode,
  isValidBarcode,
  isoToDateParts,
  localDay,
  mealMacros,
  mergeDay,
  normalizeName,
  parsePer100,
  pendingMealIds,
  rescaleMeal,
  ringRotations,
  rulerIndex,
  rulerValue,
  searchWords,
  stepsToWalkMinutes,
  portionsToText,
  shiftDay,
  stepGrams,
  stepValue,
  sumMacros,
  textToPortions,
  viewDay,
} from './nutrition';

describe('normalizeName', () => {
  it('quita tildes, mayúsculas y espacios de más, igual que el servidor', () => {
    expect(normalizeName('  Plátano   MADURO ')).toBe('platano maduro');
    expect(normalizeName('PLÁTANO')).toBe('platano');
    expect(normalizeName('Ñame')).toBe('name');
  });
});

describe('mealMacros', () => {
  it('escala los valores por 100 g a los gramos comidos, con un decimal', () => {
    expect(mealMacros({ kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3 }, 180)).toEqual({
      kcal: 234,
      proteinG: 4.9,
      carbsG: 50.4,
      fatG: 0.5,
    });
  });
});

describe('sumMacros', () => {
  it('suma y redondea a un decimal', () => {
    expect(
      sumMacros([
        { kcal: 100.04, proteinG: 1.11, carbsG: 2, fatG: 0 },
        { kcal: 50, proteinG: 1.11, carbsG: 0, fatG: 0.5 },
      ]),
    ).toEqual({ kcal: 150, proteinG: 2.2, carbsG: 2, fatG: 0.5 });
    expect(sumMacros([])).toEqual({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  });
});

const meal = (clientId: string, grams = 100): LocalMeal => ({
  clientId,
  eatenOn: '2026-12-08',
  meal: 'almuerzo',
  foodId: 'f1',
  foodName: 'Arroz',
  grams,
  kcal: grams,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
});

describe('pendingMealIds', () => {
  it('separa lo que falta subir de lo que falta borrar, e ignora lo demás', () => {
    const p = pendingMealIds([
      { kind: 'meal_upsert', payload: { athleteId: 'a', body: { clientId: 'm1' } } },
      { kind: 'meal_delete', payload: { athleteId: 'a', clientId: 'm2' } },
      { kind: 'sets', payload: { sessionId: 's1', sets: [] } },
      { kind: 'weight', payload: { athleteId: 'a', body: { clientId: 'w1' } } },
    ]);
    expect([...p.upserts]).toEqual(['m1']);
    expect([...p.deletes]).toEqual(['m2']);
  });
});

describe('mergeDay', () => {
  it('lo del servidor, más lo pendiente de subir (gana lo local), menos lo pendiente de borrar', () => {
    const server = [meal('subida', 100), meal('editada', 100), meal('borrada', 100)];
    const local = [meal('editada', 250), meal('sin-subir', 80), meal('vieja', 50)];
    const out = mergeDay(server, local, {
      upserts: new Set(['editada', 'sin-subir']),
      deletes: new Set(['borrada']),
    });
    const byId = Object.fromEntries(out.map((m) => [m.clientId, m.grams]));
    // "vieja" ya no está pendiente ni en el servidor: alguien la borró en otro lado.
    expect(byId).toEqual({ subida: 100, editada: 250, 'sin-subir': 80 });
  });
});

describe('localDay y shiftDay', () => {
  it('usa la fecha LOCAL del teléfono, no la UTC', () => {
    // 8 de diciembre, 20:30 hora local: en UTC-6 ya es el 9.
    expect(localDay(new Date(2026, 11, 8, 20, 30))).toBe('2026-12-08');
    expect(localDay(new Date(2026, 0, 5, 0, 5))).toBe('2026-01-05');
  });

  it('mueve días cruzando meses y años', () => {
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDay('2026-12-08', -6)).toBe('2026-12-02');
  });
});

describe('portionsToText y textToPortions', () => {
  it('ida y vuelta, con coma decimal y espacios', () => {
    const p = [
      { label: '1 taza', grams: 180 },
      { label: '1/2 taza', grams: 90.5 },
    ];
    expect(textToPortions(portionsToText(p))).toEqual(p);
    expect(textToPortions(' 1 taza = 180 ;1 unidad=50,5; ')).toEqual([
      { label: '1 taza', grams: 180 },
      { label: '1 unidad', grams: 50.5 },
    ]);
    expect(textToPortions('')).toEqual([]);
  });

  it('rechaza lo mal escrito en vez de guardar basura', () => {
    expect(textToPortions('1 taza')).toBeNull();
    expect(textToPortions('=180')).toBeNull();
    expect(textToPortions('1 taza=0')).toBeNull();
    expect(textToPortions('1 taza=mucho')).toBeNull();
  });
});

describe('viewDay', () => {
  it('sin día elegido es HOY al momento de preguntar, no al montar la pantalla', () => {
    expect(viewDay(null, new Date(2026, 11, 8, 23, 50))).toBe('2026-12-08');
    // La pantalla quedó abierta toda la noche: a la mañana siguiente, "hoy" es el 9.
    expect(viewDay(null, new Date(2026, 11, 9, 7, 0))).toBe('2026-12-09');
  });

  it('un día elegido a mano se queda', () => {
    expect(viewDay('2026-12-05', new Date(2026, 11, 9, 7, 0))).toBe('2026-12-05');
  });
});

describe('parsePer100', () => {
  it('acepta coma decimal y cero escrito', () => {
    expect(parsePer100({ kcal: '130', proteinG: '2,7', carbsG: '28', fatG: '0' })).toEqual({
      kcal: 130,
      proteinG: 2.7,
      carbsG: 28,
      fatG: 0,
    });
  });

  it('un campo vacío o que no es número es un error, no un cero', () => {
    expect(parsePer100({ kcal: '', proteinG: '2', carbsG: '28', fatG: '0' })).toBeNull();
    expect(parsePer100({ kcal: '130', proteinG: 'x', carbsG: '28', fatG: '0' })).toBeNull();
    expect(parsePer100({ kcal: '-1', proteinG: '2', carbsG: '28', fatG: '0' })).toBeNull();
  });
});

describe('stepGrams', () => {
  it('avanza de a 10 g y redondea al múltiplo de 5 más cercano', () => {
    expect(stepGrams(160, 10)).toBe(170);
    expect(stepGrams(163, -10)).toBe(155);
  });

  it('no baja de 5 ni pasa de 5000', () => {
    expect(stepGrams(5, -10)).toBe(5);
    expect(stepGrams(4995, 10)).toBe(5000);
  });
});

describe('datePartsToIso', () => {
  it('arma YYYY-MM-DD con ceros', () => {
    expect(datePartsToIso('5', '6', '1996')).toBe('1996-06-05');
  });

  it('rechaza fechas que no existen o incompletas', () => {
    expect(datePartsToIso('31', '2', '1996')).toBeNull();
    expect(datePartsToIso('29', '2', '2023')).toBeNull();
    expect(datePartsToIso('29', '2', '2024')).toBe('2024-02-29');
    expect(datePartsToIso('', '6', '1996')).toBeNull();
    expect(datePartsToIso('5', '6', '96')).toBeNull();
  });

  it('isoToDateParts es la vuelta', () => {
    expect(isoToDateParts('1996-06-05')).toEqual({ day: '5', month: '6', year: '1996' });
    expect(isoToDateParts(null)).toEqual({ day: '', month: '', year: '' });
  });
});

describe('stepValue', () => {
  it('suma o resta el paso partiendo de lo escrito, con un decimal', () => {
    expect(stepValue('180', 1, 1, 100, 250)).toBe('181');
    expect(stepValue('75,5', -1, 0.5, 20, 400)).toBe('75');
    expect(stepValue('80.25', 1, 0.5, 20, 400)).toBe('80.8');
  });

  it('vacío o basura arranca del valor de respaldo', () => {
    expect(stepValue('', 1, 0.5, 20, 400, 75)).toBe('75.5');
    expect(stepValue('abc', -1, 1, 100, 250, 170)).toBe('169');
  });

  it('no se sale de los límites', () => {
    expect(stepValue('250', 1, 1, 100, 250)).toBe('250');
    expect(stepValue('20', -1, 0.5, 20, 400)).toBe('20');
  });
});

describe('bmi y bmiLabel', () => {
  it('kg / m² con un decimal', () => {
    expect(bmi(80, 180)).toBe(24.7);
    expect(bmi(60, 165)).toBe(22);
  });

  it('las categorías de la OMS', () => {
    expect(bmiLabel(18.4)).toBe('Bajo peso');
    expect(bmiLabel(18.5)).toBe('Peso normal');
    expect(bmiLabel(24.9)).toBe('Peso normal');
    expect(bmiLabel(25)).toBe('Sobrepeso');
    expect(bmiLabel(30)).toBe('Obesidad');
  });
});

describe('ageOn', () => {
  it('años cumplidos a esa fecha', () => {
    expect(ageOn('1996-06-15', '2026-06-14')).toBe(29);
    expect(ageOn('1996-06-15', '2026-06-15')).toBe(30);
  });
});

describe('regla: rulerValue y rulerIndex', () => {
  it('la marca i vale min + i·paso, sin errores de coma flotante', () => {
    expect(rulerValue(0, 20, 0.5)).toBe(20);
    expect(rulerValue(121, 20, 0.5)).toBe(80.5);
    expect(rulerValue(3, 0.1, 0.1)).toBe(0.4);
  });

  it('rulerIndex es la vuelta, redondea al más cercano y no se sale', () => {
    expect(rulerIndex(80.5, 20, 0.5, 761)).toBe(121);
    expect(rulerIndex(80.6, 20, 0.5, 761)).toBe(121);
    expect(rulerIndex(5, 20, 0.5, 761)).toBe(0);
    expect(rulerIndex(999, 20, 0.5, 761)).toBe(760);
  });
});

describe('ringRotations', () => {
  // Cada mitad lleva un semicírculo cuyo arco pintado cubre [r − 45°, r + 135°];
  // la mitad derecha deja ver [0°, 180°] y la izquierda [180°, 360°].
  it('vacío: los dos arcos quedan escondidos fuera de su mitad', () => {
    expect(ringRotations(0)).toEqual({ right: -135, left: 45 });
  });

  it('a la mitad: la derecha llena, la izquierda todavía escondida', () => {
    expect(ringRotations(0.5)).toEqual({ right: 45, left: 45 });
  });

  it('tres cuartos y lleno', () => {
    expect(ringRotations(0.75)).toEqual({ right: 45, left: 135 });
    expect(ringRotations(1)).toEqual({ right: 45, left: 225 });
  });

  it('fuera de rango se recorta: pasarse de la meta no da otra vuelta', () => {
    expect(ringRotations(1.6)).toEqual(ringRotations(1));
    expect(ringRotations(-1)).toEqual(ringRotations(0));
  });
});

describe('rescaleMeal y copyMeal', () => {
  const base = meal('m1', 160);
  const arroz = { ...base, kcal: 265.6, proteinG: 4, carbsG: 41.1, fatG: 8.8 };

  it('cambiar los gramos escala las macros (son lineales)', () => {
    expect(rescaleMeal(arroz, 80)).toMatchObject({
      clientId: 'm1',
      grams: 80,
      kcal: 132.8,
      proteinG: 2,
      carbsG: 20.6,
      fatG: 4.4,
    });
  });

  it('copiar crea otra comida (otro id) en el día y momento pedidos, mismas macros', () => {
    const c = copyMeal(arroz, '2026-12-09', 'cena', 'nuevo');
    expect(c).toEqual({ ...arroz, clientId: 'nuevo', eatenOn: '2026-12-09', meal: 'cena' });
  });
});

describe('agua y actividades pendientes', () => {
  const vaso = (clientId: string, day = '2026-12-08', ml = 250) => ({ clientId, day, ml });
  const rows = [
    { kind: 'nutri' as const, payload: { entity: 'water', method: 'POST', clientId: 'a', body: vaso('a') } },
    { kind: 'nutri' as const, payload: { entity: 'water', method: 'POST', clientId: 'b', body: vaso('b') } },
    { kind: 'nutri' as const, payload: { entity: 'water', method: 'DELETE', clientId: 'b' } },
    { kind: 'nutri' as const, payload: { entity: 'water', method: 'DELETE', clientId: 's2' } },
    { kind: 'nutri' as const, payload: { entity: 'activity', method: 'POST', clientId: 'x', body: {} } },
    { kind: 'meal_delete' as const, payload: { clientId: 's1' } },
  ];

  it('separa por tipo y el último envío de cada uno gana', () => {
    const p = pendingTracking(rows, 'water');
    expect(p.upserts.map((u) => u.clientId)).toEqual(['a']);
    expect([...p.deletes].sort()).toEqual(['b', 's2']);
  });

  it('mezcla lo del servidor con lo pendiente de ese día', () => {
    const server = [vaso('s1'), vaso('s2')];
    const p = pendingTracking<ReturnType<typeof vaso>>(rows, 'water');
    expect(mergeEntries(server, p, '2026-12-08').map((v) => v.clientId)).toEqual(['s1', 'a']);
    expect(mergeEntries(server, p, '2026-12-09').map((v) => v.clientId)).toEqual(['s1']);
  });
});

describe('ayuno', () => {
  it('cuenta horas y minutos desde que empezó', () => {
    const now = new Date('2026-12-09T12:05:00Z');
    expect(fastElapsed('2026-12-08T20:00:00Z', now)).toEqual({ hours: 16, minutes: 5, ms: 57_900_000 });
    expect(fastElapsed('2026-12-09T13:00:00Z', now)).toEqual({ hours: 0, minutes: 0, ms: 0 });
  });
});

describe('receta', () => {
  const arroz = { kcal: 130, proteinG: 2.7, carbsG: 28, fatG: 0.3 };
  const aceite = { kcal: 884, proteinG: 0, carbsG: 0, fatG: 100 };
  it('reparte el total entre el peso del plato cocido', () => {
    const r = recipePer100([{ food: arroz, grams: 185 }, { food: aceite, grams: 10 }], 555);
    expect(r).toEqual({ kcal: 59.3, proteinG: 0.9, carbsG: 9.3, fatG: 1.9 });
  });
  it('sin peso cocido usa la suma de los ingredientes; vacío es null', () => {
    expect(recipePer100([{ food: arroz, grams: 200 }], null)?.kcal).toBe(130);
    expect(recipePer100([], null)).toBeNull();
  });
});

describe('exportar', () => {
  it('una fila por día, con la meta vacía si no hay', () => {
    const macros = { kcal: 1800.5, proteinG: 120, carbsG: 200, fatG: 60 };
    const micros = { fiberG: 20, calciumMg: 500, ironMg: 9, vitaminCMg: 40, sodiumMg: 1500, mealsWithData: 3 };
    const csv = daysToCsv([
      { day: '2026-12-08', trainingDay: true, targets: macros, totals: macros, waterMl: 2000, activityKcal: 300, micros },
      { day: '2026-12-09', trainingDay: false, targets: null, totals: macros, waterMl: 0, activityKcal: 0, micros },
    ]);
    expect(csv.split('\n')).toEqual([
      'fecha,tipo,kcal,proteina_g,carbos_g,grasa_g,meta_kcal,meta_proteina_g,agua_ml,actividades_kcal,fibra_g,sodio_mg',
      '2026-12-08,entreno,1800.5,120,200,60,1800.5,120,2000,300,20,1500',
      '2026-12-09,descanso,1800.5,120,200,60,,,0,0,20,1500',
    ]);
  });
});

describe('código de barras', () => {
  it('acepta EAN-13, EAN-8 y UPC-A con su dígito de control', () => {
    expect(isValidBarcode('7501055300846')).toBe(true);
    expect(isValidBarcode('00762220')).toBe(false);
    expect(isValidBarcode('96385074')).toBe(true);
    expect(isValidBarcode('036000291452')).toBe(true);
  });
  it('rechaza una lectura con un dígito mal o que no es un código', () => {
    expect(isValidBarcode('7501055300847')).toBe(false);
    expect(isValidBarcode('12345')).toBe(false);
    expect(isValidBarcode('ABC1234567890')).toBe(false);
  });
});

describe('pasos', () => {
  it('unos 100 pasos por minuto caminando; menos de medio minuto no cuenta', () => {
    expect(stepsToWalkMinutes(4230)).toBe(42);
    expect(stepsToWalkMinutes(40)).toBe(0);
    expect(stepsToWalkMinutes(90000)).toBe(600);
  });
});

describe('código de la tienda', () => {
  it('los que empiezan por 2 los pone el súper (pesados o empacados ahí)', () => {
    expect(isStoreCode('2431900419063')).toBe(true);
    expect(isStoreCode('0212345678906')).toBe(true);
    expect(isStoreCode('212345678906')).toBe(true);
  });
  it('un producto de marca no', () => {
    expect(isStoreCode('7445072001167')).toBe(false);
    expect(isStoreCode('021000658831')).toBe(false);
  });
});

describe('contar por porción', () => {
  it('cuántas rebanadas son, en plural de verdad', () => {
    expect(portionCount('1 rebanada', 20, 60)).toBe('3 rebanadas');
    expect(portionCount('1 rebanada', 20, 20)).toBe('1 rebanada');
    expect(portionCount('1 camarón grande', 8, 16)).toBe('2 camarones grandes');
    expect(portionCount('1 unidad', 30, 45)).toBe('1.5 unidades');
    expect(portionCount('1 paquete (250 g)', 250, 500)).toBe('2 paquetes (250 g)');
    expect(portionCount('1 bistec de hígado', 81, 162)).toBe('2 bistecs de hígado');
    expect(portionCount('1 taza desmenuzada', 140, 280)).toBe('2 tazas desmenuzadas');
  });
  it('si no es una cantidad redonda de porciones, null (se muestra en gramos)', () => {
    expect(portionCount('1 rebanada', 20, 33)).toBeNull();
    expect(portionCount('1/2 pechuga', 86, 172)).toBe('2 × 1/2 pechuga');
  });
});

describe('buscar por palabras', () => {
  it('cada palabra cuenta sin importar el orden; las de relleno no', () => {
    expect(searchWords('Pechuga de pavo Cinta')).toEqual(['pechuga', 'pavo', 'cinta']);
    expect(searchWords('  JAMÓN   con queso ')).toEqual(['jamon', 'queso']);
  });
  it('si solo hay relleno, se busca tal cual', () => {
    expect(searchWords('de')).toEqual(['de']);
  });
  it('escapa los comodines de LIKE', () => {
    expect(searchWords('100%_puro')).toEqual(['100\\%\\_puro']);
  });
});
