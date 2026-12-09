/**
 * Un momento del día (desayuno, almuerzo…): título y kcal, y una fila
 * horizontal de tarjetas, una por alimento, que termina en una tarjeta "+"
 * para agregar. Tocar una tarjeta abre su detalle, con la opción de borrar.
 *
 * Las tarjetas que se agregan entran con un fundido corto, y al borrar una
 * las demás se corren a cerrar el hueco (trabajo de la fila, no de la tarjeta).
 */

import { Ionicons } from '@expo/vector-icons';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { PressScale } from '@/components/PressScale';
import { Sheet } from '@/components/Sheet';
import { EASE_OUT, haptic } from '@/lib/motion';
import { type LocalMeal, sumMacros } from '@/lib/nutrition';
import { color, palette, radius, space, type } from '@/theme/tokens';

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

/** El detalle de una comida apuntada, con la opción de borrarla. */
export function MealDetailSheet({
  meal,
  onDelete,
  onClose,
}: {
  meal: LocalMeal | null;
  onDelete: (meal: LocalMeal) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={meal !== null} onClose={onClose}>
      {(close) =>
        meal ? (
          <>
            <Text style={styles.sheetTitle}>{meal.foodName}</Text>
            <Text style={[styles.grams, styles.center]}>{meal.grams} g</Text>
            <View style={styles.macroGrid}>
              <Macro label="kcal" value={Math.round(meal.kcal)} strong />
              <Macro label="proteína" value={meal.proteinG} />
              <Macro label="carbos" value={meal.carbsG} />
              <Macro label="grasa" value={meal.fatG} />
            </View>
            <PressScale
              onPress={() => {
                haptic.commit();
                close(() => onDelete(meal));
              }}
              accessibilityRole="button"
              style={styles.delete}
            >
              <Ionicons name="trash-outline" size={18} color={color.danger} />
              <Text style={styles.deleteText}>Borrar</Text>
            </PressScale>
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
