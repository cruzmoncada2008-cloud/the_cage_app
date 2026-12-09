/**
 * El perfil corporal: lo que hace falta para calcular las metas.
 *
 * El cuerpo va directo a la API (cambia poco y pedir señal para guardarlo es
 * razonable); el peso va por la cola, porque se apunta a menudo y a veces en
 * el gym sin cobertura.
 *
 * Todo centrado en una tarjeta. Nada de formatos que adivinar: sexo y
 * actividad son selectores que se deslizan, la fecha va en día / mes / año, y
 * altura y peso se ajustan con − y + (mantener presionado repite). Si falta
 * algo, ese bloque tiembla.
 */

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { ApiError } from '@/api/client';
import { getBody, putBody } from '@/api/endpoints';
import type { ActivityLevel, BodyOut, Sex } from '@/api/types';
import { PressScale } from '@/components/PressScale';
import { newClientId } from '@/db';
import { EASE_OUT, SWAP_IN, haptic } from '@/lib/motion';
import { datePartsToIso, isoToDateParts, localDay, stepValue } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { useSync } from '@/stores/sync';
import { enqueueWeight } from '@/sync/queue';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { Segmented } from './Segmented';

const SEX: { value: Sex; label: string }[] = [
  { value: 'm', label: 'Hombre' },
  { value: 'f', label: 'Mujer' },
];

const ACTIVITY: { value: ActivityLevel; label: string; help: string }[] = [
  { value: 'sedentario', label: 'Sedentario', help: 'Oficina, casi todo el día sentado' },
  { value: 'poco_activo', label: 'Poco activo', help: 'Caminas un rato al día' },
  { value: 'activo', label: 'Activo', help: 'De pie o caminando gran parte del día' },
  { value: 'muy_activo', label: 'Muy activo', help: 'Trabajo físico pesado' },
];

/** El mensaje de ayuda cambia con un fundido corto: explica el cambio de opción. */
const HELP_IN = FadeIn.duration(150);
/** Cuánto espera el "✓ Guardado" antes de volver al día. */
const SAVED_HOLD_MS = 700;

/** Carga el perfil y muestra el formulario. Lo usan Comida y Ajustes. */
export function BodyPanel({ athleteId, onSaved }: { athleteId: string; onSaved?: () => void }) {
  const remote = useRemote<BodyOut | null>(
    useCallback(() => getBody(athleteId), [athleteId]),
    [athleteId],
  );
  if (remote.loading) return <Text style={[styles.help, styles.center]}>Cargando…</Text>;
  if (remote.error) return <Text style={[styles.error, styles.center]}>{remote.error}</Text>;
  return <BodyForm athleteId={athleteId} initial={remote.data} onSaved={onSaved} />;
}

/** El "tiembla" de un bloque con algo mal: corto y sin rebote al final. */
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
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const [sexShake, shakeSex] = useShake();
  const [dateShake, shakeDate] = useShake();
  const [heightShake, shakeHeight] = useShake();
  const [weightShake, shakeWeight] = useShake();
  const [activityShake, shakeActivity] = useShake();

  // Si la pantalla se cierra antes de que termine el "✓ Guardado".
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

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
    const today = localDay();
    const age = Number(today.slice(0, 4)) - Number(year) - (today.slice(5) < birthdate.slice(5) ? 1 : 0);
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
        await enqueueWeight(athleteId, { clientId: newClientId(), measuredOn: today, kg });
        void sync();
      }
      haptic.success();
      setSaved(true);
      setWeight('');
      // Un momento para ver el ✓ antes de volver al día.
      timer.current = setTimeout(() => {
        setSaved(false);
        onSaved?.();
      }, SAVED_HOLD_MS);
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

  const help = ACTIVITY.find((a) => a.value === activity)?.help;

  return (
    <View style={styles.card}>
      <Field index={0} label="Sexo" shake={sexShake}>
        <Segmented label="Sexo" options={SEX} value={sex} onChange={setSex} />
      </Field>

      <Field index={1} label="Fecha de nacimiento" shake={dateShake}>
        <View style={styles.dateRow}>
          <DatePart value={day} onChange={setDay} placeholder="Día" max={2} />
          <Text style={styles.dateSep}>/</Text>
          <DatePart value={month} onChange={setMonth} placeholder="Mes" max={2} />
          <Text style={styles.dateSep}>/</Text>
          <DatePart value={year} onChange={setYear} placeholder="Año" max={4} wide />
        </View>
      </Field>

      <Field index={2} label="Altura" shake={heightShake}>
        <Stepper value={height} onChange={setHeight} step={1} unit="cm" min={100} max={250} fallback={170} />
      </Field>

      <Field index={3} label={initial ? 'Peso de hoy · si te pesaste' : 'Peso de hoy'} shake={weightShake}>
        <Stepper value={weight} onChange={setWeight} step={0.5} unit="kg" min={20} max={400} fallback={75} />
      </Field>

      <Field index={4} label="Actividad fuera del gym" shake={activityShake}>
        <Segmented label="Actividad fuera del gym" options={ACTIVITY} value={activity} onChange={setActivity} />
        {help ? (
          <Animated.Text key={activity} entering={HELP_IN} style={[styles.help, styles.center]}>
            {help}
          </Animated.Text>
        ) : null}
      </Field>

      {message ? (
        <Animated.Text key={message} entering={HELP_IN} style={[styles.error, styles.center]}>
          {message}
        </Animated.Text>
      ) : null}

      <PressScale
        onPress={() => void save()}
        disabled={busy || saved}
        accessibilityRole="button"
        containerStyle={styles.saveBox}
        style={[styles.primary, saved && styles.primarySaved, busy && styles.off]}
      >
        {saved ? (
          <Animated.Text entering={SWAP_IN} style={styles.primaryText}>
            ✓ GUARDADO
          </Animated.Text>
        ) : (
          <Text style={styles.primaryText}>{busy ? 'GUARDANDO…' : 'GUARDAR'}</Text>
        )}
      </PressScale>
    </View>
  );
}

/**
 * Un bloque del formulario: etiqueta centrada y su control. Entra con un
 * pequeño escalonado al abrir la pantalla (se abre de vez en cuando, no a
 * cada rato) y tiembla si lo que tiene está mal.
 */
function Field({
  index,
  label,
  shake,
  children,
}: {
  index: number;
  label: string;
  shake: ReturnType<typeof useShake>[0];
  children: ReactNode;
}) {
  const entering = useMemo(() => FadeInDown.duration(250).delay(index * 50).easing(EASE_OUT), [index]);
  return (
    <Animated.View entering={entering}>
      <Animated.View style={[styles.field, shake]}>
        <Text style={styles.label}>{label}</Text>
        {children}
      </Animated.View>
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
      selectTextOnFocus
      accessibilityLabel={placeholder}
    />
  );
}

/** Cada cuánto repite el − o + mientras se mantiene presionado. */
const REPEAT_MS = 90;

/**
 * − valor + . Escribir también vale; los botones parten del valor escrito (o
 * del respaldo si está vacío). Mantener presionado repite hasta soltar.
 */
function Stepper({
  value,
  onChange,
  step,
  unit,
  min,
  max,
  fallback,
}: {
  value: string;
  onChange: (v: string) => void;
  step: number;
  unit: string;
  min: number;
  max: number;
  fallback: number;
}) {
  // El intervalo lee siempre el último valor, no el del render en que arrancó.
  const latest = useRef(value);
  latest.current = value;
  const repeat = useRef<ReturnType<typeof setInterval> | null>(null);

  const bump = useCallback(
    (dir: 1 | -1) => {
      const next = stepValue(latest.current, dir, step, min, max, fallback);
      if (next === latest.current) return;
      latest.current = next;
      haptic.step();
      onChange(next);
    },
    [step, min, max, fallback, onChange],
  );

  const stop = useCallback(() => {
    if (repeat.current) clearInterval(repeat.current);
    repeat.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const button = (dir: 1 | -1) => (
    <PressScale
      onPress={() => bump(dir)}
      onLongPress={() => {
        stop();
        repeat.current = setInterval(() => bump(dir), REPEAT_MS);
      }}
      delayLongPress={350}
      onPressOut={stop}
      accessibilityRole="button"
      accessibilityLabel={`${dir > 0 ? 'Más' : 'Menos'} ${step} ${unit}`}
      hitSlop={8}
      style={styles.stepBtn}
    >
      <Text style={styles.stepText}>{dir > 0 ? '+' : '−'}</Text>
    </PressScale>
  );

  return (
    <View style={styles.stepper}>
      {button(-1)}
      <View style={styles.stepValue}>
        <TextInput
          style={styles.stepInput}
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          selectTextOnFocus
          placeholder="—"
          placeholderTextColor={color.textFaint}
          accessibilityLabel={unit}
        />
        <Text style={styles.help}>{unit}</Text>
      </View>
      {button(1)}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.xl,
    padding: space.lg,
    paddingTop: space.xl,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  field: { gap: space.sm, alignItems: 'center' },
  center: { textAlign: 'center', alignSelf: 'center' },
  label: { ...type.label, color: color.textMuted, textAlign: 'center' },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  dateSep: { color: color.textFaint, fontSize: 20 },
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 20,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderRadius: radius.chip,
    textAlign: 'center',
  },
  datePart: { width: 64 },
  datePartWide: { width: 88 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl },
  stepBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { color: color.text, fontSize: 26, fontWeight: '600' },
  stepValue: { alignItems: 'center', minWidth: 110 },
  stepInput: { color: color.text, fontSize: 36, fontWeight: '800', textAlign: 'center', padding: 0, minWidth: 110 },
  saveBox: { alignSelf: 'stretch' },
  primary: {
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 15,
    borderRadius: radius.chip,
    transitionProperty: 'backgroundColor',
    transitionDuration: 200,
  },
  primarySaved: { backgroundColor: palette.a700 },
  off: { opacity: 0.5 },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
});
