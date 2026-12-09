/**
 * La hoja para apuntar una comida: buscar (o tocar un reciente), decir cuánto
 * y guardar. Todo contra la copia local del catálogo: funciona sin señal.
 *
 * Es la misma hoja que la de desviación del entreno (`DeviationSheet`): se
 * cierra arrastrándola hacia abajo y basta un golpe corto, porque decide la
 * velocidad y no solo la distancia. La comida se aplica al instante mientras
 * la hoja baja.
 */

import { useEffect, useState } from 'react';
import { Dimensions, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { Ionicons } from '@expo/vector-icons';

import { ApiError } from '@/api/client';
import { importOff, searchOff } from '@/api/endpoints';
import type { OffProductOut, PortionIO } from '@/api/types';
import { Chip } from '@/components/Chip';
import { PressScale } from '@/components/PressScale';
import { type CloseSheet, Sheet } from '@/components/Sheet';
import { type LocalFood, applyFoods, findFoodByCode, recentFoods, searchFoods } from '@/db/nutrition';
import { EASE_OUT, haptic } from '@/lib/motion';
import { type MealSlot, isStoreCode, mealMacros, portionCount, stepGrams } from '@/lib/nutrition';

import { BarcodeScanner } from './BarcodeScanner';
import { color, palette, radius, space } from '@/theme/tokens';

const MEAL_LABEL: Record<MealSlot, string> = {
  desayuno: 'el desayuno',
  almuerzo: 'el almuerzo',
  cena: 'la cena',
  merienda: 'la merienda',
};

// Con el teclado abierto, una lista más alta empuja la hoja hasta debajo del reloj.
const LIST_MAX = Dimensions.get('window').height * 0.28;

interface Props {
  /** null = cerrada. */
  slot: MealSlot | null;
  onSave: (slot: MealSlot, food: LocalFood, grams: number) => void;
  /** Se llama cuando la hoja ya terminó de bajar: ahí se desmonta. */
  onClose: () => void;
}

export function AddMealSheet({ slot, onSave, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocalFood[]>([]);
  const [recents, setRecents] = useState<LocalFood[]>([]);
  const [picked, setPicked] = useState<LocalFood | null>(null);
  const [gramsText, setGramsText] = useState('');
  const [off, setOff] = useState<OffProductOut[]>([]);
  const [offMsg, setOffMsg] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  /** La porción con la que se cuenta (− / + de una en una); null = en gramos. */
  const [unit, setUnit] = useState<PortionIO | null>(null);

  const shakeX = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.get() }] }));

  // Al abrir: limpio, con los recientes frescos. Antes de pintar, para que la
  // hoja no se quede escondida un instante si el hilo de JS va cargado.
  useEffect(() => {
    if (slot === null) return;
    setQuery('');
    setResults([]);
    setPicked(null);
    setGramsText('');
    setOff([]);
    setOffMsg(null);
    setScanning(false);
    void recentFoods().then(setRecents);
  }, [slot]);

  useEffect(() => {
    if (query.trim() === '') {
      setResults([]);
      return;
    }
    let stale = false;
    void searchFoods(query).then((r) => {
      if (!stale) setResults(r);
    });
    return () => {
      stale = true;
    };
  }, [query]);

  const pick = (f: LocalFood) => {
    haptic.step();
    setPicked(f);
    setUnit(f.portions[0] ?? null);
    setGramsText(f.portions[0] ? String(f.portions[0].grams) : '100');
  };

  const offError = (e: unknown) =>
    setOffMsg(
      e instanceof ApiError && e.offline
        ? 'Para buscar fuera del catálogo hace falta señal.'
        : e instanceof ApiError
          ? e.message
          : 'No se pudo buscar.',
    );

  const findOff = async () => {
    haptic.step();
    setOffMsg('Buscando…');
    setOff([]);
    try {
      const found = await searchOff(query.trim());
      setOff(found);
      setOffMsg(found.length === 0 ? 'Open Food Facts no encontró nada con ese nombre.' : null);
    } catch (e) {
      offError(e);
    }
  };

  /** Lo trae al catálogo del gym (y a la copia local) y lo deja elegido. */
  const pickOff = async (product: OffProductOut) => {
    setOffMsg('Agregando…');
    try {
      const food = await importOff(product.code);
      await applyFoods([food]);
      setOffMsg(null);
      pick(food);
    } catch (e) {
      offError(e);
    }
  };

  /**
   * Un código escaneado: primero en la copia del catálogo (funciona sin
   * señal si alguien del gym ya lo trajo); si no, se trae de Open Food Facts.
   */
  const onScanned = async (code: string) => {
    setScanning(false);
    // UPC-A (12 dígitos) y su forma EAN-13 (con un 0 delante) son el mismo producto.
    const local =
      (await findFoodByCode(code)) ?? (code.length === 12 ? await findFoodByCode(`0${code}`) : null);
    if (local) return pick(local);
    if (isStoreCode(code)) {
      return setOffMsg(
        'Ese código lo pone el súper (producto pesado o empacado ahí): no está en ninguna base de datos. Búscalo por nombre.',
      );
    }
    setOffMsg('Buscando el producto…');
    try {
      const food = await importOff(code);
      await applyFoods([food]);
      setOffMsg(null);
      pick(food);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        // El servidor dice por qué: no existe, o existe sin calorías.
        setOffMsg(`${e.message} Búscalo por nombre o pídeselo a tu coach.`);
      } else {
        offError(e);
      }
    }
  };

  const grams = Number(gramsText.replace(',', '.'));
  const valid = grams > 0 && grams <= 5000;
  const preview = picked && valid ? mealMacros(picked, grams) : null;

  /** − / +: de porción en porción (una rebanada más), o de 10 en 10 gramos. */
  const step = (dir: 1 | -1) => {
    haptic.step();
    if (unit) {
      const next = Math.max(unit.grams, (valid ? grams : 0) + dir * unit.grams);
      setGramsText(String(Math.round(next * 10) / 10));
    } else {
      setGramsText(String(stepGrams(valid ? grams : 0, dir * 10)));
    }
  };

  const counted = unit && valid ? portionCount(unit.label, unit.grams, grams) : null;

  const save = (close: CloseSheet) => {
    if (slot === null || picked === null) return;
    if (!valid) {
      haptic.error();
      shakeX.set(
        withSequence(
          ...[10, -9, 7, -5, 3, 0].map((v) => withTiming(v, { duration: 45, easing: EASE_OUT })),
        ),
      );
      return;
    }
    haptic.success();
    close(() => onSave(slot, picked, grams));
  };

  return (
    <Sheet visible={slot !== null} onClose={onClose}>
      {(close) => (
              <>

                <Text style={styles.title}>{picked ? picked.name : 'Agregar comida'}</Text>
                <Text style={styles.subject}>
                  {picked
                    ? `Por 100 g: ${picked.kcal} kcal · ${picked.proteinG} g proteína`
                    : `para ${slot ? MEAL_LABEL[slot] : ''}`}
                </Text>

                {picked === null ? (
                  <>
                    {scanning ? (
                      <BarcodeScanner onCode={(c) => void onScanned(c)} onCancel={() => setScanning(false)} />
                    ) : (
                      <View style={styles.searchRow}>
                        <TextInput
                          style={[styles.input, styles.grow]}
                          value={query}
                          onChangeText={setQuery}
                          placeholder="Buscar: arroz, pollo, frijoles…"
                          placeholderTextColor={color.textFaint}
                          accessibilityLabel="Buscar alimento"
                          autoCorrect={false}
                        />
                        <PressScale
                          onPress={() => {
                            haptic.step();
                            setOffMsg(null);
                            setScanning(true);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Escanear código de barras"
                          style={styles.scanBtn}
                        >
                          <Ionicons name="barcode-outline" size={22} color={color.text} />
                        </PressScale>
                      </View>
                    )}
                    {query.trim() === '' && recents.length > 0 ? (
                      <>
                        <Text style={styles.label}>Recientes</Text>
                        <View style={styles.wrap}>
                          {recents.map((f) => (
                            <Chip key={f.id} label={f.name} active={false} onPress={() => pick(f)} />
                          ))}
                        </View>
                      </>
                    ) : null}
                    {query.trim() !== '' && results.length === 0 ? (
                      <Text style={styles.help}>
                        Nada con ese nombre. Si es la primera vez, abre Comida con señal para bajar el
                        catálogo; si falta un alimento, pídeselo a tu coach.
                      </Text>
                    ) : null}
                    <ScrollView style={{ maxHeight: LIST_MAX }} keyboardShouldPersistTaps="handled">
                      {off.map((p) => (
                        <Pressable
                          key={p.code}
                          onPress={() => void pickOff(p)}
                          accessibilityRole="button"
                          style={({ pressed }) => [styles.result, pressed && styles.pressed]}
                        >
                          <View style={styles.iconChip}>
                            <Ionicons name="globe-outline" size={16} color={color.accent} />
                          </View>
                          <Text style={styles.resultName} numberOfLines={2}>
                            {p.name}
                          </Text>
                          <View style={styles.resultKcal}>
                            <Text style={styles.resultKcalValue}>{p.kcal}</Text>
                            <Text style={styles.help}>kcal/100 g</Text>
                          </View>
                        </Pressable>
                      ))}
                      {results.map((f) => (
                        <Pressable
                          key={f.id}
                          onPress={() => pick(f)}
                          accessibilityRole="button"
                          style={({ pressed }) => [styles.result, pressed && styles.pressed]}
                        >
                          <View style={styles.iconChip}>
                            <Ionicons
                              name={f.source === 'off' ? 'barcode-outline' : 'restaurant-outline'}
                              size={16}
                              color={color.accent}
                            />
                          </View>
                          <Text style={styles.resultName} numberOfLines={2}>
                            {f.name}
                          </Text>
                          <View style={styles.resultKcal}>
                            <Text style={styles.resultKcalValue}>{f.kcal}</Text>
                            <Text style={styles.help}>kcal/100 g</Text>
                          </View>
                        </Pressable>
                      ))}
                    </ScrollView>
                    {query.trim().length >= 2 ? (
                      <Pressable onPress={() => void findOff()} accessibilityRole="button" hitSlop={8}>
                        <Text style={styles.link}>¿No está? Buscar en Open Food Facts</Text>
                      </Pressable>
                    ) : null}
                    {offMsg ? <Text style={styles.help}>{offMsg}</Text> : null}
                  </>
                ) : (
                  <>
                    {picked.portions.length > 0 ? (
                      <View style={styles.wrap}>
                        {picked.portions.map((p) => (
                          <Chip
                            key={p.label}
                            label={`${p.label} · ${p.grams} g`}
                            active={unit?.label === p.label}
                            onPress={() => {
                              haptic.step();
                              // Tocarla otra vez suma una más: "3 rebanadas" sin pesar nada.
                              const again = unit?.label === p.label && valid;
                              setUnit(p);
                              setGramsText(String(again ? Math.round((grams + p.grams) * 10) / 10 : p.grams));
                            }}
                          />
                        ))}
                        <Chip
                          label="gramos"
                          active={unit === null}
                          onPress={() => {
                            haptic.step();
                            setUnit(null);
                          }}
                        />
                      </View>
                    ) : null}

                    <Animated.View style={[styles.stepper, shakeStyle]}>
                      <PressScale
                        onPress={() => step(-1)}
                        accessibilityRole="button"
                        accessibilityLabel={unit ? `${unit.label} menos` : '10 gramos menos'}
                        hitSlop={8}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepText}>−</Text>
                      </PressScale>
                      <View style={styles.gramsBox}>
                        <TextInput
                          style={styles.gramsInput}
                          value={gramsText}
                          onChangeText={setGramsText}
                          keyboardType="decimal-pad"
                          selectTextOnFocus
                          accessibilityLabel="Gramos"
                        />
                        <Text style={styles.help}>{counted ? `gramos · ${counted}` : 'gramos'}</Text>
                      </View>
                      <PressScale
                        onPress={() => step(1)}
                        accessibilityRole="button"
                        accessibilityLabel={unit ? `${unit.label} más` : '10 gramos más'}
                        hitSlop={8}
                        style={styles.stepBtn}
                      >
                        <Text style={styles.stepText}>+</Text>
                      </PressScale>
                    </Animated.View>

                    <View style={styles.macros}>
                      <Macro label="kcal" value={preview?.kcal} strong />
                      <Macro label="proteína" value={preview?.proteinG} />
                      <Macro label="carbos" value={preview?.carbsG} />
                      <Macro label="grasa" value={preview?.fatG} />
                    </View>

                    <View style={styles.row}>
                      <PressScale
                        onPress={() => setPicked(null)}
                        accessibilityRole="button"
                        containerStyle={styles.grow}
                        style={styles.secondary}
                      >
                        <Text style={styles.secondaryText}>Otro alimento</Text>
                      </PressScale>
                      <PressScale
                        onPress={() => save(close)}
                        accessibilityRole="button"
                        containerStyle={styles.grow}
                        style={[styles.primary, !valid && styles.off]}
                      >
                        <Text style={styles.primaryText}>GUARDAR</Text>
                      </PressScale>
                    </View>
                  </>
                )}
              </>
      )}
    </Sheet>
  );
}

function Macro({ label, value, strong }: { label: string; value?: number; strong?: boolean }) {
  return (
    <View style={styles.macro}>
      <Text style={[styles.macroValue, strong && styles.macroStrong]}>{value ?? '–'}</Text>
      <Text style={styles.macroLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: color.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  subject: { color: color.textMuted, fontSize: 13, marginTop: -6 },
  label: { color: color.textMuted, fontSize: 10.5, fontWeight: '500', letterSpacing: 2.9, textTransform: 'uppercase' },
  help: { color: color.textMuted, fontSize: 13 },
  link: { color: color.accent, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  grow: { flex: 1 },
  searchRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  scanBtn: {
    width: 46,
    height: 46,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.chip,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  resultName: { color: color.text, fontSize: 15, flex: 1 },
  resultKcal: { alignItems: 'flex-end' },
  resultKcalValue: { color: color.text, fontSize: 15, fontWeight: '700' },
  iconChip: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { backgroundColor: color.rowHighlight },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg },
  stepBtn: {
    width: 52,
    height: 52,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { color: color.text, fontSize: 24, fontWeight: '600' },
  gramsBox: { alignItems: 'center', minWidth: 110 },
  gramsInput: {
    color: color.text,
    fontSize: 34,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    padding: 0,
    minWidth: 110,
  },
  macros: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: space.md,
    borderRadius: radius.chip,
    backgroundColor: color.bgSunken,
  },
  macro: { alignItems: 'center', flex: 1 },
  macroValue: { color: color.text, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  macroStrong: { color: color.accent },
  macroLabel: { color: color.textMuted, fontSize: 11 },
  primary: {
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
  },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
  off: { opacity: 0.4 },
  secondary: {
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  secondaryText: { color: color.text, fontSize: 13 },
});
