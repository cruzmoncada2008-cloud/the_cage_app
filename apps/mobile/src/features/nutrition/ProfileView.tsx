/**
 * El perfil corporal, como una lista de datos: arriba el IMC y debajo una
 * fila por dato (peso, altura, edad, sexo, actividad) con su valor. Tocar una
 * fila abre una hoja solo para ese dato, y se guarda al confirmar.
 *
 * La primera vez (sin perfil) se muestra el formulario completo, porque
 * sin todos los datos no hay metas que calcular.
 *
 * El cuerpo va directo a la API; el peso va por la cola, porque se apunta a
 * menudo y a veces sin señal.
 */

import { Ionicons } from '@expo/vector-icons';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { ApiError } from '@/api/client';
import { getBody, listWeights, putBody } from '@/api/endpoints';
import type { ActivityLevel, BodyIn, BodyOut, Sex, WeightOut } from '@/api/types';
import { PressScale } from '@/components/PressScale';
import { type CloseSheet, Sheet } from '@/components/Sheet';
import { newClientId } from '@/db';
import { EASE_OUT, haptic } from '@/lib/motion';
import { ageOn, bmi, bmiLabel, datePartsToIso, isoToDateParts, localDay } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { useSync } from '@/stores/sync';
import { connectHealth, healthAvailable, latestHealthWeight } from '@/sync/health';
import { enqueueWeight } from '@/sync/queue';
import { color, palette, radius, space, type } from '@/theme/tokens';

import { BodyForm } from './BodyForm';
import { RulerPicker } from './RulerPicker';

const SEX: { value: Sex; label: string; help?: string }[] = [
  { value: 'm', label: 'Hombre' },
  { value: 'f', label: 'Mujer' },
];

const ACTIVITY: { value: ActivityLevel; label: string; help: string }[] = [
  { value: 'sedentario', label: 'Sedentario', help: 'Oficina, casi todo el día sentado' },
  { value: 'poco_activo', label: 'Poco activo', help: 'Caminas un rato al día' },
  { value: 'activo', label: 'Activo', help: 'De pie o caminando gran parte del día' },
  { value: 'muy_activo', label: 'Muy activo', help: 'Trabajo físico pesado' },
];

type Edit = 'peso' | 'altura' | 'nacimiento' | 'sexo' | 'actividad';

/** Las secciones entran escalonadas al abrir la pantalla (se abre de vez en cuando). */
const enter = (i: number) => FadeInDown.duration(250).delay(i * 50).easing(EASE_OUT);

/**
 * Carga el perfil y el último peso. Sin perfil, el formulario completo.
 * `onSaved`: terminó el formulario de la primera vez. `onChanged`: se cambió
 * un dato desde la lista (las metas hay que volver a pedirlas).
 */
export function BodyPanel({
  athleteId,
  onSaved,
  onChanged,
}: {
  athleteId: string;
  onSaved?: () => void;
  onChanged?: () => void;
}) {
  const remote = useRemote(
    useCallback(async () => {
      const [body, weights] = await Promise.all([getBody(athleteId), listWeights(athleteId, 1)]);
      return { body, weight: weights[0] ?? null };
    }, [athleteId]),
    [athleteId],
  );
  if (remote.loading && !remote.data) return <Text style={[styles.help, styles.center]}>Cargando…</Text>;
  if (remote.error || !remote.data) return <Text style={[styles.error, styles.center]}>{remote.error}</Text>;
  if (remote.data.body === null) {
    return (
      <BodyForm
        athleteId={athleteId}
        initial={null}
        onSaved={() => {
          remote.reload();
          onSaved?.();
        }}
      />
    );
  }
  return (
    <ProfileList
      athleteId={athleteId}
      initialBody={remote.data.body}
      initialWeight={remote.data.weight}
      onChanged={onChanged}
    />
  );
}

function ProfileList({
  athleteId,
  initialBody,
  initialWeight,
  onChanged,
}: {
  athleteId: string;
  initialBody: BodyOut;
  initialWeight: WeightOut | null;
  onChanged?: () => void;
}) {
  const sync = useSync((s) => s.sync);
  const [body, setBody] = useState(initialBody);
  const [weight, setWeight] = useState(initialWeight);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [draft, setDraft] = useState(0);
  const [date, setDate] = useState(isoToDateParts(initialBody.birthdate));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [health, setHealth] = useState(false);
  useEffect(() => {
    void healthAvailable().then(setHealth);
  }, []);

  const open = (what: Edit) => {
    haptic.step();
    setMessage(null);
    if (what === 'peso') setDraft(weight?.kg ?? 75);
    if (what === 'altura') setDraft(body.heightCm);
    if (what === 'nacimiento') setDate(isoToDateParts(body.birthdate));
    setEdit(what);
  };

  /** Guarda un cambio del cuerpo. Si falla, la hoja se queda abierta con el motivo. */
  const saveBody = async (patch: Partial<BodyIn>, close: CloseSheet) => {
    setBusy(true);
    try {
      const saved = await putBody(athleteId, { ...body, ...patch });
      haptic.success();
      close(() => setBody(saved));
      onChanged?.();
    } catch (e) {
      haptic.error();
      const api = e instanceof ApiError ? e : null;
      setMessage(api?.offline ? 'Sin señal: inténtalo con conexión.' : (api?.message ?? 'No se pudo guardar.'));
    } finally {
      setBusy(false);
    }
  };

  const saveWeight = async (close: CloseSheet) => {
    const today = localDay();
    await enqueueWeight(athleteId, { clientId: newClientId(), measuredOn: today, kg: draft });
    haptic.success();
    close(() => setWeight({ measuredOn: today, kg: draft }));
    void sync();
    onChanged?.();
  };

  /** El último peso de Health Connect (báscula, Samsung Health…), con su fecha. */
  const importWeight = async (close: CloseSheet) => {
    setMessage(null);
    if (!(await connectHealth())) {
      haptic.error();
      return setMessage('Health Connect no dio permiso para leer el peso.');
    }
    const found = await latestHealthWeight();
    if (found === null) {
      haptic.error();
      return setMessage('Health Connect no tiene pesos de los últimos 30 días.');
    }
    const measuredOn = localDay(found.day);
    await enqueueWeight(athleteId, { clientId: newClientId(), measuredOn, kg: found.kg });
    haptic.success();
    close(() => setWeight({ measuredOn, kg: found.kg }));
    void sync();
    onChanged?.();
  };

  const saveDate = (close: CloseSheet) => {
    const iso = datePartsToIso(date.day, date.month, date.year);
    if (iso === null) {
      haptic.error();
      return setMessage('Esa fecha no existe.');
    }
    const age = ageOn(iso);
    if (age < 10 || age > 100) {
      haptic.error();
      return setMessage('Revisa el año.');
    }
    void saveBody({ birthdate: iso }, close);
  };

  const index = weight ? bmi(weight.kg, body.heightCm) : null;
  const activity = ACTIVITY.find((a) => a.value === body.activityLevel);
  const [y, m, d] = body.birthdate.split('-');

  return (
    <View style={styles.page}>
      <Animated.View entering={enter(0)} style={styles.bmiCard}>
        {index !== null ? (
          <>
            <Text style={styles.bmiValue}>{index.toFixed(1)}</Text>
            <Text style={styles.bmiCaption}>IMC</Text>
            <View style={styles.bmiChip}>
              <Text style={styles.bmiChipText}>{bmiLabel(index)}</Text>
            </View>
            <Text style={[styles.help, styles.center]}>
              En atletas con mucho músculo el IMC sobrestima: no distingue músculo de grasa.
            </Text>
          </>
        ) : (
          <Text style={[styles.help, styles.center]}>Apunta tu peso para ver tu IMC.</Text>
        )}
      </Animated.View>

      <Section index={1} title="Cuerpo">
        <Tile
          icon="scale-outline"
          title="Peso"
          value={weight ? `${weight.kg} kg` : 'Sin apuntar'}
          detail={weight ? (weight.measuredOn === localDay() ? 'Hoy' : weight.measuredOn) : undefined}
          onPress={() => open('peso')}
        />
        <Tile icon="resize-outline" title="Altura" value={`${body.heightCm} cm`} onPress={() => open('altura')} />
        <Tile
          icon="calendar-outline"
          title="Edad"
          value={`${ageOn(body.birthdate)} años`}
          detail={`${Number(d)}/${Number(m)}/${y}`}
          onPress={() => open('nacimiento')}
        />
        <Tile
          icon="person-outline"
          title="Sexo"
          value={body.sex === 'm' ? 'Hombre' : 'Mujer'}
          onPress={() => open('sexo')}
          last
        />
      </Section>

      <Section index={2} title="Fuera del gym">
        <Tile
          icon="walk-outline"
          title="Actividad"
          value={activity?.label ?? '—'}
          detail={activity?.help}
          onPress={() => open('actividad')}
          last
        />
      </Section>

      <Sheet visible={edit !== null} onClose={() => setEdit(null)}>
        {(close) => (
          <>
            {edit === 'peso' ? (
              <>
                <Text style={styles.sheetTitle}>Peso de hoy</Text>
                <RulerPicker min={30} max={250} step={0.5} initial={draft} unit="kg" majorEvery={10} onChange={setDraft} />
                <SaveButton busy={busy} onPress={() => void saveWeight(close)} />
                {health ? (
                  <Pressable onPress={() => void importWeight(close)} accessibilityRole="button" hitSlop={8}>
                    <Text style={[styles.healthLink, styles.center]}>Traer el último de Health Connect</Text>
                  </Pressable>
                ) : null}
              </>
            ) : null}

            {edit === 'altura' ? (
              <>
                <Text style={styles.sheetTitle}>Altura</Text>
                <RulerPicker min={120} max={230} step={1} initial={draft} unit="cm" majorEvery={10} onChange={setDraft} />
                <SaveButton busy={busy} onPress={() => void saveBody({ heightCm: draft }, close)} />
              </>
            ) : null}

            {edit === 'nacimiento' ? (
              <>
                <Text style={styles.sheetTitle}>Fecha de nacimiento</Text>
                <View style={styles.dateRow}>
                  <DateField value={date.day} max={2} label="Día" onChange={(v) => setDate((s) => ({ ...s, day: v }))} />
                  <Text style={styles.dateSep}>/</Text>
                  <DateField value={date.month} max={2} label="Mes" onChange={(v) => setDate((s) => ({ ...s, month: v }))} />
                  <Text style={styles.dateSep}>/</Text>
                  <DateField value={date.year} max={4} label="Año" wide onChange={(v) => setDate((s) => ({ ...s, year: v }))} />
                </View>
                <SaveButton busy={busy} onPress={() => saveDate(close)} />
              </>
            ) : null}

            {edit === 'sexo' ? (
              <>
                <Text style={styles.sheetTitle}>Sexo</Text>
                <Options
                  options={SEX}
                  value={body.sex}
                  onPick={(v) => (v === body.sex ? close() : void saveBody({ sex: v }, close))}
                />
              </>
            ) : null}

            {edit === 'actividad' ? (
              <>
                <Text style={styles.sheetTitle}>Actividad fuera del gym</Text>
                <Text style={[styles.help, styles.center]}>El entreno se suma aparte, según tus días de gym.</Text>
                <Options
                  options={ACTIVITY}
                  value={body.activityLevel}
                  onPick={(v) => (v === body.activityLevel ? close() : void saveBody({ activityLevel: v }, close))}
                />
              </>
            ) : null}

            {message ? <Text style={[styles.error, styles.center]}>{message}</Text> : null}
          </>
        )}
      </Sheet>
    </View>
  );
}

function Section({ index, title, children }: { index: number; title: string; children: ReactNode }) {
  return (
    <Animated.View entering={enter(index)} style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.group}>{children}</View>
    </Animated.View>
  );
}

/** Una fila: icono en su recuadro, el dato y su valor, y la flecha. */
function Tile({
  icon,
  title,
  value,
  detail,
  onPress,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  value: string;
  detail?: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <PressScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${value}. Cambiar`}
      style={[styles.tile, !last && styles.tileDivider]}
    >
      <View style={styles.iconChip}>
        <Ionicons name={icon} size={20} color={color.accent} />
      </View>
      <View style={styles.tileText}>
        <Text style={styles.tileTitle}>{title}</Text>
        {detail ? <Text style={styles.help}>{detail}</Text> : null}
      </View>
      <Text style={styles.tileValue}>{value}</Text>
      <Ionicons name="chevron-forward" size={18} color={color.textMuted} />
    </PressScale>
  );
}

function Options<T extends string>({
  options,
  value,
  onPick,
}: {
  options: { value: T; label: string; help?: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <View style={styles.group} accessibilityRole="radiogroup">
      {options.map((o, i) => {
        const active = o.value === value;
        return (
          <PressScale
            key={o.value}
            onPress={() => {
              haptic.step();
              onPick(o.value);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            style={[styles.option, i < options.length - 1 && styles.tileDivider]}
          >
            <View style={styles.tileText}>
              <Text style={[styles.tileTitle, active && styles.optionActive]}>{o.label}</Text>
              {o.help ? <Text style={styles.help}>{o.help}</Text> : null}
            </View>
            <Ionicons
              name={active ? 'radio-button-on' : 'radio-button-off'}
              size={22}
              color={active ? color.accent : color.textMuted}
            />
          </PressScale>
        );
      })}
    </View>
  );
}

function DateField({
  value,
  max,
  label,
  wide,
  onChange,
}: {
  value: string;
  max: number;
  label: string;
  wide?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <TextInput
      style={[styles.dateInput, wide && styles.dateWide]}
      value={value}
      onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, max))}
      keyboardType="number-pad"
      placeholder={label}
      placeholderTextColor={color.textFaint}
      maxLength={max}
      selectTextOnFocus
      accessibilityLabel={label}
    />
  );
}

function SaveButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  return (
    <PressScale onPress={onPress} disabled={busy} accessibilityRole="button" style={[styles.primary, busy && styles.off]}>
      <Text style={styles.primaryText}>{busy ? 'GUARDANDO…' : 'GUARDAR'}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  page: { gap: space.xl },
  center: { textAlign: 'center', alignSelf: 'center' },
  help: { ...type.meta, color: color.textMuted },
  error: { ...type.meta, color: color.danger },
  bmiCard: {
    alignItems: 'center',
    gap: space.xs,
    padding: space.xl,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
  },
  bmiValue: { color: color.text, fontSize: 52, fontWeight: '800', letterSpacing: -1 },
  bmiCaption: { ...type.label, color: color.textMuted },
  bmiChip: {
    marginVertical: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: 999,
    backgroundColor: palette.a800,
  },
  bmiChipText: { color: palette.a100, fontSize: 14, fontWeight: '600' },
  section: { gap: space.sm },
  sectionTitle: { ...type.label, color: color.textMuted, marginLeft: space.xs },
  group: {
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bgRaised,
    overflow: 'hidden',
  },
  tile: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  tileDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.border },
  iconChip: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: palette.n900,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: { flex: 1, gap: 2 },
  tileTitle: { ...type.body, color: color.text },
  tileValue: { ...type.body, color: color.text, fontWeight: '600' },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  optionActive: { color: color.accent, fontWeight: '600' },
  sheetTitle: { ...type.title, color: color.text, textAlign: 'center' },
  healthLink: { ...type.meta, color: color.accent, paddingVertical: space.sm },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
  dateSep: { color: color.textFaint, fontSize: 20 },
  dateInput: {
    width: 64,
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: palette.n900,
    color: color.text,
    fontSize: 20,
    fontWeight: '600',
    paddingVertical: 10,
    borderRadius: radius.chip,
    textAlign: 'center',
  },
  dateWide: { width: 88 },
  primary: { backgroundColor: color.accent, alignItems: 'center', paddingVertical: 15, borderRadius: radius.chip },
  off: { opacity: 0.5 },
  primaryText: { color: color.onAccent, fontSize: 13, fontWeight: '600', letterSpacing: 2.4 },
});
