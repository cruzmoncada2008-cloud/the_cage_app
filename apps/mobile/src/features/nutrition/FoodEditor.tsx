/**
 * Los alimentos del gym, para el coach: crear y corregir los propios, armar
 * recetas con ingredientes del catálogo, y agregar porciones caseras a los del
 * INCAP y Open Food Facts (sus valores no se tocan).
 */

import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import { createFood, createRecipe, deleteFood, syncFoods, updateFood } from '@/api/endpoints';
import type { FoodIn, FoodOut } from '@/api/types';
import {
  normalizeName,
  parsePer100,
  portionsToText,
  recipePer100,
  textToPortions,
} from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { color, palette, radius, space, type } from '@/theme/tokens';

const SOURCE_LABEL: Record<FoodOut['source'], string> = {
  incap: 'INCAP',
  custom: 'Del gym',
  off: 'Open Food Facts',
};

const EMPTY: FoodIn = { name: '', kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, portions: [] };

export function FoodEditor() {
  const remote = useRemote(useCallback(() => syncFoods(null), []), []);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<FoodOut | 'new' | 'recipe' | null>(null);

  const list = useMemo(() => {
    const foods = remote.data?.foods ?? [];
    const q = normalizeName(query);
    return q === '' ? foods.filter((f) => f.source === 'custom') : foods.filter((f) => f.nameNorm.includes(q));
  }, [remote.data, query]);

  if (editing === 'recipe') {
    return (
      <RecipeForm
        foods={remote.data?.foods ?? []}
        onDone={() => {
          setEditing(null);
          remote.reload();
        }}
      />
    );
  }

  if (editing !== null) {
    return (
      <FoodForm
        food={editing === 'new' ? null : editing}
        onDone={() => {
          setEditing(null);
          remote.reload();
        }}
      />
    );
  }

  return (
    <View style={styles.box}>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar en el catálogo (vacío = los del gym)"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Buscar alimento"
      />
      {remote.error ? <Text style={styles.error}>{remote.error}</Text> : null}
      {list.map((f) => (
        <Pressable
          key={f.id}
          onPress={() => setEditing(f)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          <Text style={styles.itemName}>{f.name}</Text>
          <Text style={styles.help}>
            {SOURCE_LABEL[f.source]} · {f.kcal} kcal · {f.proteinG} g prot. / 100 g
          </Text>
        </Pressable>
      ))}
      <Pressable onPress={() => setEditing('new')} accessibilityRole="button" style={styles.primary}>
        <Text style={styles.primaryText}>NUEVO ALIMENTO</Text>
      </Pressable>
      <Pressable
        onPress={() => setEditing('recipe')}
        accessibilityRole="button"
        style={[styles.secondary, styles.noFlex]}
      >
        <Text style={styles.secondaryText}>Nueva receta (con ingredientes)</Text>
      </Pressable>
    </View>
  );
}

function FoodForm({ food, onDone }: { food: FoodOut | null; onDone: () => void }) {
  // Los del INCAP y los de Open Food Facts: solo porciones.
  const incap = food !== null && food.source !== 'custom';
  const start = food ?? EMPTY;
  const [name, setName] = useState(start.name);
  const [nums, setNums] = useState({
    kcal: food ? String(start.kcal) : '',
    proteinG: food ? String(start.proteinG) : '',
    carbsG: food ? String(start.carbsG) : '',
    fatG: food ? String(start.fatG) : '',
  });
  const [portions, setPortions] = useState(portionsToText(start.portions));
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    const parsed = textToPortions(portions);
    if (parsed === null) return setMessage('Porciones: "1 taza=180; 1 unidad=50".');
    const values = parsePer100(nums);
    if (!name.trim() || values === null) {
      return setMessage('Falta el nombre o algún valor por 100 g.');
    }
    const body: FoodIn = { name: name.trim(), ...values, portions: parsed };
    try {
      if (food) await updateFood(food.id, body);
      else await createFood(body);
      onDone();
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'No se pudo guardar.');
    }
  };

  const remove = () => {
    if (!food) return;
    Alert.alert('Borrar alimento', `¿Quitar ${food.name} del catálogo? Las comidas ya registradas no cambian.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: () => {
          deleteFood(food.id)
            .then(onDone)
            .catch((e: unknown) => setMessage(e instanceof ApiError ? e.message : 'No se pudo borrar.'));
        },
      },
    ]);
  };

  const field = (key: keyof typeof nums, label: string) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, incap && styles.off]}
        value={nums[key]}
        onChangeText={(t) => setNums((n) => ({ ...n, [key]: t }))}
        editable={!incap}
        keyboardType="decimal-pad"
        accessibilityLabel={label}
      />
    </View>
  );

  return (
    <View style={styles.box}>
      <Text style={styles.label}>Nombre</Text>
      <TextInput
        style={[styles.input, incap && styles.off]}
        value={name}
        onChangeText={setName}
        editable={!incap}
        placeholder="Gallo pinto de la casa"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Nombre"
      />
      {food && incap ? (
        <Text style={styles.help}>
          {SOURCE_LABEL[food.source]}: solo se le pueden agregar porciones.
        </Text>
      ) : null}
      <Text style={styles.help}>Valores por 100 g</Text>
      <View style={styles.row}>
        {field('kcal', 'kcal')}
        {field('proteinG', 'Proteína')}
        {field('carbsG', 'Carbos')}
        {field('fatG', 'Grasa')}
      </View>
      <Text style={styles.label}>Porciones</Text>
      <TextInput
        style={styles.input}
        value={portions}
        onChangeText={setPortions}
        placeholder="1 taza=180; 1 unidad=50"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Porciones"
      />
      {message ? <Text style={styles.help}>{message}</Text> : null}
      <View style={styles.row}>
        <Pressable onPress={onDone} accessibilityRole="button" style={styles.secondary}>
          <Text style={styles.secondaryText}>Cancelar</Text>
        </Pressable>
        <Pressable onPress={() => void save()} accessibilityRole="button" style={[styles.primary, styles.grow]}>
          <Text style={styles.primaryText}>GUARDAR</Text>
        </Pressable>
      </View>
      {food && !incap ? (
        <Pressable onPress={remove} accessibilityRole="button">
          <Text style={styles.error}>Borrar del catálogo</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Un plato hecho de ingredientes del catálogo. Se guarda como un alimento más. */
function RecipeForm({ foods, onDone }: { foods: FoodOut[]; onDone: () => void }) {
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<{ food: FoodOut; grams: string }[]>([]);
  const [cooked, setCooked] = useState('');
  const [portions, setPortions] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const found = useMemo(() => {
    const q = normalizeName(query);
    return q === '' ? [] : foods.filter((f) => f.nameNorm.includes(q)).slice(0, 6);
  }, [foods, query]);

  const num = (t: string) => Number(t.replace(',', '.'));
  const ingredients = items
    .map((i) => ({ food: i.food, grams: num(i.grams) }))
    .filter((i) => Number.isFinite(i.grams) && i.grams > 0);
  const cookedG = cooked.trim() === '' ? null : num(cooked);
  const preview = recipePer100(ingredients, cookedG !== null && cookedG > 0 ? cookedG : null);

  const save = async () => {
    const parsed = textToPortions(portions);
    if (parsed === null) return setMessage('Porciones: "1 taza=180; 1 plato=350".');
    if (!name.trim() || ingredients.length === 0) {
      return setMessage('Falta el nombre o algún ingrediente con sus gramos.');
    }
    try {
      await createRecipe({
        name: name.trim(),
        ingredients: ingredients.map((i) => ({ foodId: i.food.id, grams: i.grams })),
        cookedWeightG: cookedG !== null && cookedG > 0 ? cookedG : null,
        portions: parsed,
      });
      onDone();
    } catch (e) {
      setMessage(e instanceof ApiError ? e.message : 'No se pudo guardar.');
    }
  };

  return (
    <View style={styles.box}>
      <Text style={styles.label}>Nombre del plato</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="Gallo pinto de la casa"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Nombre del plato"
      />
      <Text style={styles.label}>Ingredientes (en crudo)</Text>
      {items.map((it, idx) => (
        <View key={`${it.food.id}-${idx}`} style={styles.ingredient}>
          <Text style={[styles.itemName, styles.grow]} numberOfLines={1}>
            {it.food.name}
          </Text>
          <TextInput
            style={[styles.input, styles.gramsInput]}
            value={it.grams}
            onChangeText={(t) =>
              setItems((list) => list.map((x, j) => (j === idx ? { ...x, grams: t } : x)))
            }
            keyboardType="decimal-pad"
            placeholder="g"
            placeholderTextColor={color.textFaint}
            accessibilityLabel={`Gramos de ${it.food.name}`}
          />
          <Pressable
            onPress={() => setItems((list) => list.filter((_, j) => j !== idx))}
            accessibilityRole="button"
            accessibilityLabel={`Quitar ${it.food.name}`}
            hitSlop={8}
          >
            <Text style={styles.error}>Quitar</Text>
          </Pressable>
        </View>
      ))}
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Agregar ingrediente: arroz, aceite…"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Buscar ingrediente"
      />
      {found.map((f) => (
        <Pressable
          key={f.id}
          onPress={() => {
            setItems((list) => [...list, { food: f, grams: f.portions[0] ? String(f.portions[0].grams) : '100' }]);
            setQuery('');
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.item, pressed && styles.pressed]}
        >
          <Text style={styles.itemName}>+ {f.name}</Text>
        </Pressable>
      ))}
      <Text style={styles.label}>Peso del plato ya hecho (g)</Text>
      <TextInput
        style={styles.input}
        value={cooked}
        onChangeText={setCooked}
        keyboardType="decimal-pad"
        placeholder="Vacío = la suma de los ingredientes"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Peso del plato ya hecho en gramos"
      />
      <Text style={styles.help}>
        {preview
          ? `Por 100 g: ${preview.kcal} kcal · ${preview.proteinG} g prot. · ${preview.carbsG} g carbos · ${preview.fatG} g grasa`
          : 'Agrega ingredientes para ver sus valores por 100 g.'}
      </Text>
      <Text style={styles.label}>Porciones</Text>
      <TextInput
        style={styles.input}
        value={portions}
        onChangeText={setPortions}
        placeholder="1 taza=180; 1 plato=350"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Porciones"
      />
      {message ? <Text style={styles.help}>{message}</Text> : null}
      <View style={styles.row}>
        <Pressable onPress={onDone} accessibilityRole="button" style={styles.secondary}>
          <Text style={styles.secondaryText}>Cancelar</Text>
        </Pressable>
        <Pressable onPress={() => void save()} accessibilityRole="button" style={[styles.primary, styles.grow]}>
          <Text style={styles.primaryText}>GUARDAR RECETA</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ingredient: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  gramsInput: { width: 72, textAlign: 'right' },
  noFlex: { flex: 0 },
  box: {
    gap: space.sm,
    padding: space.md,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.card,
    backgroundColor: color.bgRaised,
  },
  row: { flexDirection: 'row', gap: space.sm },
  field: { flex: 1, gap: space.xs },
  grow: { flex: 1 },
  label: { ...type.label, color: color.textMuted },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 15,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.chip,
  },
  off: { opacity: 0.5 },
  item: {
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  itemName: { ...type.body, color: color.text },
  pressed: { backgroundColor: color.rowHighlight },
  primary: {
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.chip,
  },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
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
