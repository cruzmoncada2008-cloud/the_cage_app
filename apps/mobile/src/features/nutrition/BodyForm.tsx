/**
 * El perfil corporal: lo que hace falta para calcular las metas.
 *
 * El cuerpo va directo a la API (cambia poco y pedir señal para guardarlo es
 * razonable); el peso va por la cola, porque se apunta a menudo y a veces en
 * el gym sin cobertura.
 */

import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ApiError } from '@/api/client';
import { getBody, putBody } from '@/api/endpoints';
import type { ActivityLevel, BodyOut, Sex } from '@/api/types';
import { Chip } from '@/components/Chip';
import { newClientId } from '@/db';
import { localDay } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { useSync } from '@/stores/sync';
import { enqueueWeight } from '@/sync/queue';
import { color, palette, radius, space, type } from '@/theme/tokens';

const ACTIVITY: { value: ActivityLevel; label: string; help: string }[] = [
  { value: 'sedentario', label: 'Sedentario', help: 'Oficina, casi todo sentado' },
  { value: 'poco_activo', label: 'Poco activo', help: 'Camina un rato al día' },
  { value: 'activo', label: 'Activo', help: 'De pie o caminando gran parte del día' },
  { value: 'muy_activo', label: 'Muy activo', help: 'Trabajo físico pesado' },
];

/** Carga el perfil y muestra el formulario. Lo usan Comida y Ajustes. */
export function BodyPanel({ athleteId, onSaved }: { athleteId: string; onSaved?: () => void }) {
  const remote = useRemote<BodyOut | null>(
    useCallback(() => getBody(athleteId), [athleteId]),
    [athleteId],
  );
  if (remote.loading) return <Text style={styles.help}>Cargando…</Text>;
  if (remote.error) return <Text style={styles.error}>{remote.error}</Text>;
  return <BodyForm athleteId={athleteId} initial={remote.data} onSaved={onSaved} />;
}

function BodyForm({
  athleteId,
  initial,
  onSaved,
}: {
  athleteId: string;
  initial: BodyOut | null;
  onSaved?: () => void;
}) {
  const sync = useSync((s) => s.sync);
  const [sex, setSex] = useState<Sex | null>(initial?.sex ?? null);
  const [birthdate, setBirthdate] = useState(initial?.birthdate ?? '');
  const [height, setHeight] = useState(initial ? String(initial.heightCm) : '');
  const [activity, setActivity] = useState<ActivityLevel | null>(initial?.activityLevel ?? null);
  const [weight, setWeight] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const save = async () => {
    const heightCm = Number(height.replace(',', '.'));
    const kg = weight.trim() === '' ? null : Number(weight.replace(',', '.'));
    if (sex === null || activity === null) return setMessage('Elige sexo y nivel de actividad.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthdate)) {
      return setMessage('La fecha de nacimiento va como AAAA-MM-DD.');
    }
    // La misma regla que el servidor: entre 10 y 100 años.
    const [by, bm, bd] = birthdate.split('-').map(Number) as [number, number, number];
    const now = new Date();
    const age =
      now.getFullYear() - by - (now.getMonth() + 1 < bm || (now.getMonth() + 1 === bm && now.getDate() < bd) ? 1 : 0);
    if (!(age >= 10 && age <= 100)) return setMessage('Revisa la fecha de nacimiento: el año parece mal.');
    if (!(heightCm >= 100 && heightCm <= 250)) return setMessage('La altura va en cm (100–250).');
    if (kg !== null && !(kg >= 20 && kg <= 400)) return setMessage('El peso va en kg (20–400).');
    if (initial === null && kg === null) return setMessage('Apunta tu peso de hoy.');

    setBusy(true);
    setMessage(null);
    try {
      await putBody(athleteId, { sex, birthdate, heightCm, activityLevel: activity });
      if (kg !== null) {
        await enqueueWeight(athleteId, { clientId: newClientId(), measuredOn: localDay(), kg });
        void sync();
      }
      setWeight('');
      setMessage('Guardado.');
      onSaved?.();
    } catch (e) {
      const api = e instanceof ApiError ? e : null;
      setMessage(
        api?.offline ? 'Sin señal: inténtalo cuando tengas conexión.' : (api?.message ?? 'No se pudo guardar.'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Sexo</Text>
      <View style={styles.row}>
        <Chip label="Hombre" active={sex === 'm'} onPress={() => setSex('m')} />
        <Chip label="Mujer" active={sex === 'f'} onPress={() => setSex('f')} />
      </View>

      <Text style={styles.label}>Fecha de nacimiento</Text>
      <TextInput
        style={styles.input}
        value={birthdate}
        onChangeText={setBirthdate}
        placeholder="1996-06-15"
        placeholderTextColor={color.textFaint}
        autoCapitalize="none"
        accessibilityLabel="Fecha de nacimiento"
      />

      <Text style={styles.label}>Altura (cm)</Text>
      <TextInput
        style={styles.input}
        value={height}
        onChangeText={setHeight}
        keyboardType="decimal-pad"
        placeholder="175"
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Altura en centímetros"
      />

      <Text style={styles.label}>Peso de hoy (kg)</Text>
      <TextInput
        style={styles.input}
        value={weight}
        onChangeText={setWeight}
        keyboardType="decimal-pad"
        placeholder={initial ? 'Déjalo vacío si no te pesaste' : '80'}
        placeholderTextColor={color.textFaint}
        accessibilityLabel="Peso de hoy en kilos"
      />

      <Text style={styles.label}>Actividad fuera del gym</Text>
      <View style={styles.row}>
        {ACTIVITY.map((a) => (
          <Chip
            key={a.value}
            label={a.label}
            active={activity === a.value}
            onPress={() => setActivity(a.value)}
          />
        ))}
      </View>
      {activity ? (
        <Text style={styles.help}>{ACTIVITY.find((a) => a.value === activity)?.help}</Text>
      ) : null}

      {message ? <Text style={styles.help}>{message}</Text> : null}

      <Pressable
        onPress={() => void save()}
        disabled={busy}
        accessibilityRole="button"
        style={({ pressed }) => [styles.primary, (pressed || busy) && styles.primaryPressed]}
      >
        <Text style={styles.primaryText}>{busy ? 'GUARDANDO…' : 'GUARDAR'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  label: { ...type.label, color: color.textMuted, marginTop: space.sm },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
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
  primary: {
    marginTop: space.md,
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
  },
  primaryPressed: { backgroundColor: palette.accentEdge },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
});
