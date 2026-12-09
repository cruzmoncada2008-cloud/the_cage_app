/**
 * La hoja para apuntar una comida: buscar (o tocar un reciente), decir cuánto
 * y guardar. Todo contra la copia local del catálogo: funciona sin señal.
 *
 * Es la misma hoja que la de desviación del entreno (`DeviationSheet`): se
 * cierra arrastrándola hacia abajo y basta un golpe corto, porque decide la
 * velocidad y no solo la distancia. La comida se aplica al instante mientras
 * la hoja baja.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Chip } from '@/components/Chip';
import { PressScale } from '@/components/PressScale';
import { type LocalFood, recentFoods, searchFoods } from '@/db/nutrition';
import { EASE_OUT, EASE_SHEET, haptic, project, rubberband } from '@/lib/motion';
import { type MealSlot, mealMacros, stepGrams } from '@/lib/nutrition';
import { color, palette, radius, space } from '@/theme/tokens';

const MEAL_LABEL: Record<MealSlot, string> = {
  desayuno: 'el desayuno',
  almuerzo: 'el almuerzo',
  cena: 'la cena',
  merienda: 'la merienda',
};

const LIST_MAX = Dimensions.get('window').height * 0.45;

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

  // ── La hoja: posición, altura medida y arrastre (igual que DeviationSheet) ──
  const y = useSharedValue(Dimensions.get('window').height);
  const startY = useSharedValue(0);
  const height = useSharedValue(600);
  const shakeX = useSharedValue(0);

  const dismiss = useCallback(
    (then?: () => void) => {
      then?.();
      y.set(
        withTiming(height.get(), { duration: 220, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        }),
      );
    },
    [y, height, onClose],
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-10, 10])
        .onStart(() => {
          cancelAnimation(y);
          startY.set(y.get());
        })
        .onUpdate((e) => {
          const next = startY.get() + e.translationY;
          y.set(next >= 0 ? next : rubberband(next, height.get()));
        })
        .onEnd((e) => {
          if (y.get() + project(e.velocityY) > height.get() * 0.4) {
            y.set(
              withSpring(
                height.get(),
                { duration: 300, dampingRatio: 1, velocity: e.velocityY, overshootClamping: true },
                (finished) => {
                  if (finished) scheduleOnRN(onClose);
                },
              ),
            );
          } else {
            y.set(withSpring(0, { duration: 300, dampingRatio: 0.8, velocity: e.velocityY }));
            scheduleOnRN(haptic.commit);
          }
        }),
    [y, startY, height, onClose],
  );

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(y.get(), [0, height.get()], [1, 0], Extrapolation.CLAMP),
  }));
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.get() }] }));

  // Al abrir: limpio, con los recientes frescos. Antes de pintar, para que la
  // hoja no se quede escondida un instante si el hilo de JS va cargado.
  useEffect(() => {
    if (slot === null) return;
    setQuery('');
    setResults([]);
    setPicked(null);
    setGramsText('');
    void recentFoods().then(setRecents);
  }, [slot]);

  useLayoutEffect(() => {
    if (slot !== null) y.set(withTiming(0, { duration: 300, easing: EASE_SHEET }));
  }, [slot, y]);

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
    setGramsText(f.portions[0] ? String(f.portions[0].grams) : '100');
  };

  const grams = Number(gramsText.replace(',', '.'));
  const valid = grams > 0 && grams <= 5000;
  const preview = picked && valid ? mealMacros(picked, grams) : null;

  const step = (delta: number) => {
    haptic.step();
    setGramsText(String(stepGrams(valid ? grams : 0, delta)));
  };

  const save = () => {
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
    dismiss(() => onSave(slot, picked, grams));
  };

  return (
    <Modal visible={slot !== null} transparent animationType="none" onRequestClose={() => dismiss()}>
      {/* En Android un Modal es otra ventana: los gestos necesitan su propia raíz. */}
      <GestureHandlerRootView style={styles.lift}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
        <KeyboardAvoidingView style={styles.lift} behavior="padding">
          <Pressable style={styles.lift} onPress={() => dismiss()} accessibilityLabel="Cerrar" />

          <GestureDetector gesture={pan}>
            <Animated.View
              onLayout={(e) => height.set(e.nativeEvent.layout.height)}
              style={[styles.sheet, sheetStyle]}
            >
              <View style={styles.grabber} />
              <View style={styles.body}>
                <Text style={styles.title}>{picked ? picked.name : 'Agregar comida'}</Text>
                <Text style={styles.subject}>
                  {picked
                    ? `Por 100 g: ${picked.kcal} kcal · ${picked.proteinG} g proteína`
                    : `para ${slot ? MEAL_LABEL[slot] : ''}`}
                </Text>

                {picked === null ? (
                  <>
                    <TextInput
                      style={styles.input}
                      value={query}
                      onChangeText={setQuery}
                      placeholder="Buscar: arroz, pollo, frijoles…"
                      placeholderTextColor={color.textFaint}
                      accessibilityLabel="Buscar alimento"
                      autoCorrect={false}
                    />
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
                      {results.map((f) => (
                        <Pressable
                          key={f.id}
                          onPress={() => pick(f)}
                          accessibilityRole="button"
                          style={({ pressed }) => [styles.result, pressed && styles.pressed]}
                        >
                          <Text style={styles.resultName}>{f.name}</Text>
                          <Text style={styles.help}>{f.kcal} kcal / 100 g</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  </>
                ) : (
                  <>
                    {picked.portions.length > 0 ? (
                      <View style={styles.wrap}>
                        {picked.portions.map((p) => (
                          <Chip
                            key={p.label}
                            label={`${p.label} · ${p.grams} g`}
                            active={grams === p.grams}
                            onPress={() => {
                              haptic.step();
                              setGramsText(String(p.grams));
                            }}
                          />
                        ))}
                      </View>
                    ) : null}

                    <Animated.View style={[styles.stepper, shakeStyle]}>
                      <PressScale
                        onPress={() => step(-10)}
                        accessibilityRole="button"
                        accessibilityLabel="10 gramos menos"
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
                        <Text style={styles.help}>gramos</Text>
                      </View>
                      <PressScale
                        onPress={() => step(10)}
                        accessibilityRole="button"
                        accessibilityLabel="10 gramos más"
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
                        onPress={save}
                        accessibilityRole="button"
                        containerStyle={styles.grow}
                        style={[styles.primary, !valid && styles.off]}
                      >
                        <Text style={styles.primaryText}>GUARDAR</Text>
                      </PressScale>
                    </View>
                  </>
                )}
              </View>
            </Animated.View>
          </GestureDetector>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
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
  lift: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(10,10,10,0.72)' },
  sheet: {
    backgroundColor: color.bgRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: 1,
    borderColor: color.border,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: color.border,
    alignSelf: 'center',
    marginTop: space.md,
  },
  body: { padding: space.lg, paddingBottom: space.xxl, gap: space.md },
  title: { color: color.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.3 },
  subject: { color: color.textMuted, fontSize: 13, marginTop: -6 },
  label: { color: color.textMuted, fontSize: 10.5, fontWeight: '500', letterSpacing: 2.9, textTransform: 'uppercase' },
  help: { color: color.textMuted, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  row: { flexDirection: 'row', gap: space.sm },
  grow: { flex: 1 },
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
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  resultName: { color: color.text, fontSize: 15 },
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
