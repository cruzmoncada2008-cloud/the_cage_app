/**
 * Los alimentos del gym, para el coach: crear y corregir los propios, y
 * agregar porciones caseras a los del INCAP (sus valores no se tocan).
 */

import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import { createFood, deleteFood, syncFoods, updateFood } from '@/api/endpoints';
import type { FoodIn, FoodOut } from '@/api/types';
import { normalizeName, portionsToText, textToPortions } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { color, palette, radius, space, type } from '@/theme/tokens';

const EMPTY: FoodIn = { name: '', kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, portions: [] };

export function FoodEditor() {
  const remote = useRemote(useCallback(() => syncFoods(null), []), []);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<FoodOut | 'new' | null>(null);

  const list = useMemo(() => {
    const foods = remote.data?.foods ?? [];
    const q = normalizeName(query);
    return q === '' ? foods.filter((f) => f.source === 'custom') : foods.filter((f) => f.nameNorm.includes(q));
  }, [remote.data, query]);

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
            {f.source === 'incap' ? 'INCAP' : 'Del gym'} · {f.kcal} kcal · {f.proteinG} g prot. / 100 g
          </Text>
        </Pressable>
      ))}
      <Pressable onPress={() => setEditing('new')} accessibilityRole="button" style={styles.primary}>
        <Text style={styles.primaryText}>NUEVO ALIMENTO</Text>
      </Pressable>
    </View>
  );
}

function FoodForm({ food, onDone }: { food: FoodOut | null; onDone: () => void }) {
  const incap = food?.source === 'incap';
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
    const values = Object.fromEntries(
      Object.entries(nums).map(([k, v]) => [k, Number(v.replace(',', '.'))]),
    ) as Record<keyof typeof nums, number>;
    if (!name.trim() || Object.values(values).some((v) => !(v >= 0))) {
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
      {incap ? <Text style={styles.help}>Del INCAP: solo se le pueden agregar porciones.</Text> : null}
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

const styles = StyleSheet.create({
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
