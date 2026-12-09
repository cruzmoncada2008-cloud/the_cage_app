/**
 * El perfil corporal: lo que hace falta para calcular las metas.
 *
 * El cuerpo va directo a la API (cambia poco y pedir señal para guardarlo es
 * razonable); el peso va por la cola, porque se apunta a menudo y a veces en
 * el gym sin cobertura.
 *
 * Nada de formatos que adivinar: la fecha va en día / mes / año, y altura y
 * peso se ajustan con − y + (o escribiendo). Si falta algo, el campo tiembla.
 */

import { type ReactNode, useCallback, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { ApiError } from '@/api/client';
import { getBody, putBody } from '@/api/endpoints';
import type { ActivityLevel, BodyOut, Sex } from '@/api/types';
import { Chip } from '@/components/Chip';
import { PressScale } from '@/components/PressScale';
import { newClientId } from '@/db';
import { EASE_OUT, haptic } from '@/lib/motion';
import { datePartsToIso, isoToDateParts, localDay } from '@/lib/nutrition';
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

/** El "tiembla" de un campo con algo mal: corto y sin rebote al final. */
function useShake() {
  const x = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const shake = () => {
    haptic.error();
    x.set(withSequence(...[10, -9, 7, -5, 3, 0].map((v) => withTiming(v, { duration: 45, easing: EASE_OUT }))));
  };
  return [style, shake] as const;
}

const num = (s: string) => Number(s.replace(',', '.'));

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
  const start = isoToDateParts(initial?.birthdate ?? null);
  const [sex, setSex] = useState<Sex | null>(initial?.sex ?? null);
  const [day, setDay] = useState(start.day);
  const [month, setMonth] = useState(start.month);
  const [year, setYear] = useState(start.year);
  // Vacío hasta que el atleta lo ponga: un valor por defecto se guardaría sin que nadie lo mire.
  const [height, setHeight] = useState(initial ? String(initial.heightCm) : '');
  const [activity, setActivity] = useState<ActivityLevel | null>(initial?.activityLevel ?? null);
  // Vacío = no se pesó hoy (si ya tiene perfil, el peso es opcional).
  const [weight, setWeight] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [sexShake, shakeSex] = useShake();
  const [dateShake, shakeDate] = useShake();
  const [heightShake, shakeHeight] = useShake();
  const [weightShake, shakeWeight] = useShake();
  const [activityShake, shakeActivity] = useShake();

  const fail = (shake: () => void, text: string) => {
    shake();
    setMessage(text);
  };

  const save = async () => {
    const birthdate = datePartsToIso(day, month, year);
    const heightCm = num(height);
    const kg = weight.trim() === '' ? null : num(weight);
    if (sex === null) return fail(shakeSex, 'Elige el sexo.');
    if (birthdate === null) return fail(shakeDate, 'Esa fecha de nacimiento no existe.');
    // La misma regla que el servidor: entre 10 y 100 años.
    const age = Number(localDay().slice(0, 4)) - Number(year) - (localDay().slice(5) < birthdate.slice(5) ? 1 : 0);
    if (!(age >= 10 && age <= 100)) return fail(shakeDate, 'Revisa el año de nacimiento.');
    if (height.trim() === '' || !(heightCm >= 100 && heightCm <= 250)) {
      return fail(shakeHeight, 'La altura va en cm (100–250).');
    }
    if (kg === null && initial === null) return fail(shakeWeight, 'Apunta tu peso de hoy.');
    if (kg !== null && !(kg >= 20 && kg <= 400)) return fail(shakeWeight, 'El peso va en kg (20–400).');
    if (activity === null) return fail(shakeActivity, 'Elige tu actividad fuera del gym.');

    setBusy(true);
    setMessage(null);
    try {
      await putBody(athleteId, { sex, birthdate, heightCm, activityLevel: activity });
      if (kg !== null) {
        await enqueueWeight(athleteId, { clientId: newClientId(), measuredOn: localDay(), kg });
        void sync();
      }
      haptic.success();
      setWeight('');
      setMessage('Guardado.');
      onSaved?.();
    } catch (e) {
      haptic.error();
      const api = e instanceof ApiError ? e : null;
      setMessage(
        api?.offline ? 'Sin señal: inténtalo cuando tengas conexión.' : (api?.message ?? 'No se pudo guardar.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const pickChip = <T,>(set: (v: T) => void, v: T) => {
    haptic.step();
    set(v);
  };

  return (
    <View style={styles.form}>
      <Field label="Sexo" shake={sexShake}>
        <View style={styles.row}>
          <Chip label="Hombre" active={sex === 'm'} onPress={() => pickChip(setSex, 'm' as Sex)} />
          <Chip label="Mujer" active={sex === 'f'} onPress={() => pickChip(setSex, 'f' as Sex)} />
        </View>
      </Field>

      <Field label="Fecha de nacimiento" shake={dateShake}>
        <View style={styles.row}>
          <DatePart value={day} onChange={setDay} placeholder="Día" max={2} />
          <DatePart value={month} onChange={setMonth} placeholder="Mes" max={2} />
          <DatePart value={year} onChange={setYear} placeholder="Año" max={4} wide />
        </View>
      </Field>

      <Field label="Altura" shake={heightShake}>
        <Stepper value={height} onChange={setHeight} step={1} unit="cm" min={100} max={250} fallback={170} placeholder="—" />
      </Field>

      <Field label={initial ? 'Peso de hoy (si te pesaste)' : 'Peso de hoy'} shake={weightShake}>
        <Stepper
          value={weight}
          onChange={setWeight}
          step={0.5}
          unit="kg"
          min={20}
          max={400}
          fallback={75}
          placeholder="—"
        />
      </Field>

      <Field label="Actividad fuera del gym" shake={activityShake}>
        <View style={styles.row}>
          {ACTIVITY.map((a) => (
            <Chip
              key={a.value}
              label={a.label}
              active={activity === a.value}
              onPress={() => pickChip(setActivity, a.value)}
            />
          ))}
        </View>
        {activity ? <Text style={styles.help}>{ACTIVITY.find((a) => a.value === activity)?.help}</Text> : null}
      </Field>

      {message ? <Text style={styles.help}>{message}</Text> : null}

      <PressScale
        onPress={() => void save()}
        disabled={busy}
        accessibilityRole="button"
        style={[styles.primary, busy && styles.off]}
      >
        <Text style={styles.primaryText}>{busy ? 'GUARDANDO…' : 'GUARDAR'}</Text>
      </PressScale>
    </View>
  );
}

function Field({
  label,
  shake,
  children,
}: {
  label: string;
  shake: ReturnType<typeof useShake>[0];
  children: ReactNode;
}) {
  return (
    <Animated.View style={[styles.field, shake]}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </Animated.View>
  );
}

function DatePart({
  value,
  onChange,
  placeholder,
  max,
  wide,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  max: number;
  wide?: boolean;
}) {
  return (
    <TextInput
      style={[styles.input, styles.datePart, wide && styles.datePartWide]}
      value={value}
      onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, max))}
      keyboardType="number-pad"
      placeholder={placeholder}
      placeholderTextColor={color.textFaint}
      maxLength={max}
      accessibilityLabel={placeholder}
    />
  );
}

/** − valor + . Escribir también vale; los botones parten del valor escrito. */
function Stepper({
  value,
  onChange,
  step,
  unit,
  min,
  max,
  fallback,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  step: number;
  unit: string;
  min: number;
  max: number;
  /** Desde dónde arrancan los botones si el campo está vacío. */
  fallback?: number;
  placeholder?: string;
}) {
  const bump = (dir: 1 | -1) => {
    const base = value.trim() === '' ? (fallback ?? min) : num(value);
    const next = Math.min(max, Math.max(min, (Number.isFinite(base) ? base : min) + dir * step));
    haptic.step();
    onChange(String(Math.round(next * 10) / 10));
  };
  return (
    <View style={styles.stepper}>
      <PressScale
        onPress={() => bump(-1)}
        accessibilityRole="button"
        accessibilityLabel={`Menos ${step} ${unit}`}
        hitSlop={8}
        style={styles.stepBtn}
      >
        <Text style={styles.stepText}>−</Text>
      </PressScale>
      <View style={styles.stepValue}>
        <TextInput
          style={styles.stepInput}
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          selectTextOnFocus
          placeholder={placeholder}
          placeholderTextColor={color.textFaint}
          accessibilityLabel={unit}
        />
        <Text style={styles.help}>{unit}</Text>
      </View>
      <PressScale
        onPress={() => bump(1)}
        accessibilityRole="button"
        accessibilityLabel={`Más ${step} ${unit}`}
        hitSlop={8}
        style={styles.stepBtn}
      >
        <Text style={styles.stepText}>+</Text>
      </PressScale>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.lg },
  field: { gap: space.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  label: { ...type.label, color: color.textMuted },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 17,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.chip,
    textAlign: 'center',
  },
  datePart: { width: 72 },
  datePartWide: { width: 96 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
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
  stepValue: { alignItems: 'center', minWidth: 96 },
  stepInput: { color: color.text, fontSize: 30, fontWeight: '700', textAlign: 'center', padding: 0, minWidth: 96 },
  primary: {
    marginTop: space.sm,
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
  },
  off: { opacity: 0.5 },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
});
