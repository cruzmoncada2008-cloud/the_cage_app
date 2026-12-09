/**
 * Un momento del día (desayuno, almuerzo…): título y kcal, y una fila
 * horizontal de tarjetas, una por alimento, que termina en una tarjeta "+"
 * para agregar. Tocar una tarjeta abre su detalle, con la opción de borrar.
 *
 * Las tarjetas que se agregan entran con un fundido corto, y al borrar una
 * las demás se corren a cerrar el hueco (trabajo de la fila, no de la tarjeta).
 */

import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { PressScale } from '@/components/PressScale';
import { Sheet } from '@/components/Sheet';
import { EASE_OUT, haptic } from '@/lib/motion';
import { type LocalMeal, type MealSlot, rescaleMeal, stepGrams, sumMacros } from '@/lib/nutrition';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { Segmented } from './Segmented';

// Fuera del componente: un builder dentro del render se reconstruye cada vez.
const CARD_IN = FadeIn.duration(200).easing(EASE_OUT);
const CARD_MOVE = LinearTransition.duration(200).easing(EASE_OUT);

const CARD_W = 148;

export function MealSection({
  title,
  meals,
  onAdd,
  onOpen,
}: {
  title: string;
  meals: LocalMeal[];
  onAdd: () => void;
  onOpen: (meal: LocalMeal) => void;
}) {
  const kcal = Math.round(sumMacros(meals).kcal);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.kcal}>{kcal} kcal</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {meals.map((m) => (
          <Animated.View key={m.clientId} entering={CARD_IN} layout={CARD_MOVE}>
            <PressScale
              onPress={() => {
                haptic.step();
                onOpen(m);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${m.foodName}, ${m.grams} gramos, ${Math.round(m.kcal)} kcal. Ver o borrar`}
              style={styles.card}
            >
              <View style={styles.iconChip}>
                <Ionicons name="restaurant-outline" size={16} color={color.accent} />
              </View>
              <Text style={styles.name} numberOfLines={2}>
                {m.foodName}
              </Text>
              <View style={styles.cardFoot}>
                <Text style={styles.grams}>{m.grams} g</Text>
                <Text style={styles.cardKcal}>{Math.round(m.kcal)} kcal</Text>
              </View>
            </PressScale>
          </Animated.View>
        ))}
        <Animated.View layout={CARD_MOVE}>
          <PressScale
            onPress={() => {
              haptic.step();
              onAdd();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Agregar a ${title}`}
            style={[styles.card, styles.addCard]}
          >
            <Ionicons name="add" size={28} color={color.accent} />
            <Text style={styles.addText}>Agregar</Text>
          </PressScale>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const SLOTS: { value: MealSlot; label: string }[] = [
  { value: 'desayuno', label: 'Desayuno' },
  { value: 'almuerzo', label: 'Almuerzo' },
  { value: 'cena', label: 'Cena' },
  { value: 'merienda', label: 'Merienda' },
];

/**
 * El detalle de una comida apuntada: cambiar los gramos o el momento,
 * copiarla a hoy (lo de siempre: "lo mismo que ayer") o borrarla.
 */
export function MealDetailSheet({
  meal,
  today,
  onSave,
  onCopy,
  onDelete,
  onClose,
}: {
  meal: LocalMeal | null;
  today: string;
  onSave: (meal: LocalMeal) => void;
  onCopy: (meal: LocalMeal) => void;
  onDelete: (meal: LocalMeal) => void;
  onClose: () => void;
}) {
  const [gramsText, setGramsText] = useState('');
  const [slot, setSlot] = useState<MealSlot>('desayuno');

  useEffect(() => {
    if (!meal) return;
    setGramsText(String(meal.grams));
    setSlot(meal.meal);
  }, [meal]);

  const grams = Number(gramsText.replace(',', '.'));
  const valid = grams > 0 && grams <= 5000;
  const preview = meal && valid ? rescaleMeal(meal, grams) : meal;
  const changed = meal !== null && valid && (grams !== meal.grams || slot !== meal.meal);

  const step = (delta: number) => {
    haptic.step();
    setGramsText(String(stepGrams(valid ? grams : 0, delta)));
  };

  return (
    <Sheet visible={meal !== null} onClose={onClose}>
      {(close) =>
        meal && preview ? (
          <>
            <Text style={styles.sheetTitle}>{meal.foodName}</Text>

            <View style={styles.stepper}>
              <PressScale onPress={() => step(-10)} accessibilityLabel="10 gramos menos" hitSlop={8} style={styles.stepBtn}>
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
                <Text style={styles.grams}>gramos</Text>
              </View>
              <PressScale onPress={() => step(10)} accessibilityLabel="10 gramos más" hitSlop={8} style={styles.stepBtn}>
                <Text style={styles.stepText}>+</Text>
              </PressScale>
            </View>

            <View style={styles.macroGrid}>
              <Macro label="kcal" value={Math.round(preview.kcal)} strong />
              <Macro label="proteína" value={preview.proteinG} />
              <Macro label="carbos" value={preview.carbsG} />
              <Macro label="grasa" value={preview.fatG} />
            </View>

            <Segmented label="Momento del día" options={SLOTS} value={slot} onChange={setSlot} columns={2} />

            {changed ? (
              <PressScale
                onPress={() => {
                  haptic.success();
                  close(() => onSave({ ...rescaleMeal(meal, grams), meal: slot }));
                }}
                accessibilityRole="button"
                style={styles.primary}
              >
                <Text style={styles.primaryText}>GUARDAR CAMBIOS</Text>
              </PressScale>
            ) : null}

            <View style={styles.actions}>
              <PressScale
                onPress={() => {
                  haptic.success();
                  close(() => onCopy({ ...preview, meal: slot }));
                }}
                accessibilityRole="button"
                containerStyle={styles.grow}
                style={styles.secondary}
              >
                <Ionicons name="copy-outline" size={18} color={color.text} />
                <Text style={styles.secondaryText}>{meal.eatenOn === today ? 'Repetir' : 'Copiar a hoy'}</Text>
              </PressScale>
              <PressScale
                onPress={() => {
                  haptic.commit();
                  close(() => onDelete(meal));
                }}
                accessibilityRole="button"
                containerStyle={styles.grow}
                style={styles.delete}
              >
                <Ionicons name="trash-outline" size={18} color={color.danger} />
                <Text style={styles.deleteText}>Borrar</Text>
              </PressScale>
            </View>
          </>
        ) : null
      }
    </Sheet>
  );
}

function Macro({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <View style={styles.macro}>
      <Text style={[styles.macroValue, strong && styles.macroStrong]}>{value}</Text>
      <Text style={styles.macroLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title: { ...type.title, color: color.text },
  kcal: { ...type.meta, color: color.textMuted },
  row: { gap: space.sm, paddingRight: space.lg },
  card: {
    width: CARD_W,
    height: 116,
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
    gap: space.xs,
  },
  iconChip: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: color.text, fontSize: 14, fontWeight: '600', flex: 1 },
  cardFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  grams: { ...type.meta, color: color.textMuted },
  cardKcal: { color: color.text, fontSize: 13, fontWeight: '700' },
  addCard: {
    alignItems: 'center',
    justifyContent: 'center',
    borderStyle: 'dashed',
    backgroundColor: 'transparent',
  },
  addText: { ...type.meta, color: color.accent, fontWeight: '600' },
  center: { textAlign: 'center' },
  sheetTitle: { ...type.title, color: color.text, textAlign: 'center' },
  macroGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: space.md,
    borderRadius: radius.chip,
    backgroundColor: color.bgSunken,
  },
  macro: { alignItems: 'center', flex: 1 },
  macroValue: { color: color.text, fontSize: 17, fontWeight: '600' },
  macroStrong: { color: color.accent },
  macroLabel: { color: color.textMuted, fontSize: 11 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl },
  stepBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { color: color.text, fontSize: 24, fontWeight: '600' },
  gramsBox: { alignItems: 'center', minWidth: 100 },
  gramsInput: { color: color.text, fontSize: 32, fontWeight: '800', textAlign: 'center', padding: 0, minWidth: 100 },
  primary: { backgroundColor: color.accent, alignItems: 'center', paddingVertical: 14, borderRadius: radius.chip },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
  actions: { flexDirection: 'row', gap: space.sm },
  grow: { flex: 1 },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: 14,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  secondaryText: { color: color.text, fontSize: 14, fontWeight: '600' },
  delete: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: 14,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.danger,
  },
  deleteText: { color: color.danger, fontSize: 14, fontWeight: '600' },
});
