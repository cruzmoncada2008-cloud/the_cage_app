/**
 * Buscar un alimento y decir cuánto se comió. Todo contra la copia local del
 * catálogo: funciona sin señal.
 */

import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Chip } from '@/components/Chip';
import { type LocalFood, searchFoods } from '@/db/nutrition';
import { mealMacros } from '@/lib/nutrition';
import { color, palette, radius, space, type } from '@/theme/tokens';

export function FoodSearch({
  onSave,
  onCancel,
}: {
  onSave: (food: LocalFood, grams: number) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocalFood[]>([]);
  const [picked, setPicked] = useState<LocalFood | null>(null);
  const [grams, setGrams] = useState('');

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

  if (picked !== null) {
    const g = Number(grams.replace(',', '.'));
    const valid = g > 0 && g <= 5000;
    const preview = valid ? mealMacros(picked, g) : null;
    return (
      <View style={styles.box}>
        <Text style={styles.title}>{picked.name}</Text>
        <Text style={styles.help}>
          Por 100 g: {picked.kcal} kcal · {picked.proteinG} g proteína
        </Text>
        {picked.portions.length > 0 ? (
          <View style={styles.row}>
            {picked.portions.map((p) => (
              <Chip
                key={p.label}
                label={`${p.label} (${p.grams} g)`}
                active={grams === String(p.grams)}
                onPress={() => setGrams(String(p.grams))}
              />
            ))}
          </View>
        ) : null}
        <TextInput
          style={styles.input}
          value={grams}
          onChangeText={setGrams}
          keyboardType="decimal-pad"
          placeholder="Gramos"
          placeholderTextColor={color.textFaint}
          accessibilityLabel="Gramos"
        />
        {preview ? (
          <Text style={styles.help}>
            {preview.kcal} kcal · {preview.proteinG} g proteína · {preview.carbsG} g carbos ·{' '}
            {preview.fatG} g grasa
          </Text>
        ) : null}
        <View style={styles.row}>
          <Pressable
            onPress={() => setPicked(null)}
            accessibilityRole="button"
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Otro alimento</Text>
          </Pressable>
          <Pressable
            onPress={() => valid && onSave(picked, g)}
            disabled={!valid}
            accessibilityRole="button"
            style={[styles.primary, !valid && styles.off]}
          >
            <Text style={styles.primaryText}>GUARDAR</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        autoFocus
        placeholder="Buscar: arroz, pollo, gallo pinto…"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Buscar alimento"
      />
      {query.trim() !== '' && results.length === 0 ? (
        <Text style={styles.help}>
          Nada con ese nombre. Si es la primera vez, abre esta pestaña con señal para bajar el
          catálogo; si falta un alimento, pídeselo a tu coach.
        </Text>
      ) : null}
      {results.map((f) => (
        <Pressable
          key={f.id}
          onPress={() => {
            setPicked(f);
            setGrams(f.portions[0] ? String(f.portions[0].grams) : '');
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.result, pressed && styles.pressed]}
        >
          <Text style={styles.resultName}>{f.name}</Text>
          <Text style={styles.help}>{f.kcal} kcal / 100 g</Text>
        </Pressable>
      ))}
      <Pressable onPress={onCancel} accessibilityRole="button" style={styles.secondary}>
        <Text style={styles.secondaryText}>Cancelar</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: space.sm,
    padding: space.md,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.card,
    backgroundColor: color.bgRaised,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  title: { ...type.heading, color: color.text },
  help: { ...type.meta, color: color.textMuted },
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
  resultName: { ...type.body, color: color.text },
  pressed: { backgroundColor: color.rowHighlight },
  primary: {
    flex: 1,
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.chip,
  },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
  off: { opacity: 0.4 },
  secondary: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  secondaryText: { ...type.meta, color: color.text },
});
