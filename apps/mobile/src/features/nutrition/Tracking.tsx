/**
 * Lo que no es comida en el día: agua, actividades fuera del gym y ayuno.
 *
 * Igual que las comidas, nada espera a la red: se encola (tipo `nutri`) y la
 * pantalla se pinta con lo del servidor más lo pendiente (`mergeEntries`).
 * Las kcal de una actividad las calcula el servidor con el último peso: hasta
 * que sube, la actividad se ve sin kcal y no suma a la meta.
 */

import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import type { ActivityCatalogOut, ActivityIn, FastingIO, MicrosOut, WaterOut } from '@/api/types';
import { Chip } from '@/components/Chip';
import { PressScale } from '@/components/PressScale';
import { type CloseSheet, Sheet } from '@/components/Sheet';
import { haptic } from '@/lib/motion';
import { fastElapsed, normalizeName, stepsToWalkMinutes } from '@/lib/nutrition';
import { color, palette, radius, space } from '@/theme/tokens';

/** Los pasos de hoy: Health Connect no está (null), falta conectarlo ('off'), o los pasos. */
export type StepsState = null | 'off' | number;

/** Una actividad como se pinta: las pendientes todavía no traen kcal. */
export type DayActivity = ActivityIn & { name?: string; kcal?: number };

// ── Agua ─────────────────────────────────────────────────────────────────────

export function WaterCard({
  entries,
  goalMl,
  onAdd,
  onUndo,
}: {
  entries: WaterOut[];
  goalMl: number | null;
  onAdd: (ml: number) => void;
  onUndo: (last: WaterOut) => void;
}) {
  const total = entries.reduce((s, w) => s + w.ml, 0);
  const last = entries.at(-1);
  const pct = goalMl ? Math.min(1, total / goalMl) : 0;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="water-outline" size={18} color={color.accent} />
        <Text style={styles.title}>Agua</Text>
        <Text style={styles.value}>
          {(total / 1000).toFixed(2)}
          <Text style={styles.muted}>{goalMl ? ` / ${(goalMl / 1000).toFixed(1)} L` : ' L'}</Text>
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct * 100}%` }]} />
      </View>
      <View style={styles.row}>
        {[250, 500].map((ml) => (
          <PressScale
            key={ml}
            onPress={() => {
              haptic.commit();
              onAdd(ml);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Agregar ${ml} mililitros`}
            containerStyle={styles.grow}
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>+{ml} ml</Text>
          </PressScale>
        ))}
        <PressScale
          onPress={() => {
            if (!last) return;
            haptic.step();
            onUndo(last);
          }}
          accessibilityRole="button"
          accessibilityLabel="Quitar el último vaso"
          style={[styles.iconBtn, !last && styles.off]}
        >
          <Ionicons name="arrow-undo-outline" size={18} color={color.text} />
        </PressScale>
      </View>
    </View>
  );
}

// ── Actividades ──────────────────────────────────────────────────────────────

export function ActivitiesCard({
  activities,
  extraKcal,
  onAdd,
  onRemove,
  steps = null,
  onConnectHealth,
  onAddSteps,
}: {
  activities: DayActivity[];
  extraKcal: number;
  onAdd: () => void;
  onRemove: (a: DayActivity) => void;
  /** Solo hoy. null = no se ofrece nada. */
  steps?: StepsState;
  onConnectHealth?: () => void;
  onAddSteps?: (steps: number) => void;
}) {
  const walk = typeof steps === 'number' ? stepsToWalkMinutes(steps) : 0;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="walk-outline" size={18} color={color.accent} />
        <Text style={styles.title}>Actividades</Text>
        {extraKcal > 0 ? <Text style={styles.value}>+{extraKcal} kcal a tu meta</Text> : null}
      </View>
      {activities.map((a) => (
        <View key={a.clientId} style={styles.listRow}>
          <Text style={styles.listName} numberOfLines={1}>
            {a.name ?? a.activity} · {a.minutes} min
          </Text>
          <Text style={styles.muted}>{a.kcal === undefined ? 'subiendo…' : `${a.kcal} kcal`}</Text>
          <Pressable
            onPress={() => {
              haptic.step();
              onRemove(a);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Borrar ${a.name ?? a.activity}`}
            hitSlop={10}
          >
            <Ionicons name="close" size={18} color={color.textMuted} />
          </Pressable>
        </View>
      ))}
      <Pressable onPress={onAdd} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.link}>+ Agregar actividad</Text>
      </Pressable>
      {steps === 'off' ? (
        <Pressable onPress={onConnectHealth} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.link}>Ver tus pasos de hoy (Health Connect)</Text>
        </Pressable>
      ) : null}
      {typeof steps === 'number' ? (
        <View style={styles.listRow}>
          <Text style={styles.listName}>Pasos hoy: {steps.toLocaleString('es')}</Text>
          {walk > 0 ? (
            <Pressable
              onPress={() => {
                haptic.commit();
                onAddSteps?.(steps);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Contar ${walk} minutos de caminata`}
              hitSlop={8}
            >
              <Text style={styles.link}>Contar como {walk} min de caminata</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function AddActivitySheet({
  visible,
  catalog,
  onSave,
  onClose,
}: {
  visible: boolean;
  catalog: ActivityCatalogOut[];
  onSave: (a: ActivityCatalogOut, minutes: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<ActivityCatalogOut | null>(null);
  const [minutes, setMinutes] = useState(30);

  useEffect(() => {
    if (!visible) return;
    setQuery('');
    setPicked(null);
    setMinutes(30);
  }, [visible]);

  const shown = useMemo(() => {
    const q = normalizeName(query);
    return q === '' ? catalog : catalog.filter((a) => normalizeName(a.name).includes(q));
  }, [catalog, query]);

  const save = (close: CloseSheet) => {
    if (!picked) return;
    haptic.success();
    close(() => onSave(picked, minutes));
  };

  return (
    <Sheet visible={visible} onClose={onClose}>
      {(close) =>
        picked === null ? (
          <>
            <Text style={styles.sheetTitle}>Agregar actividad</Text>
            <TextInput
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              placeholder="Buscar: caminar, fútbol, bici…"
              placeholderTextColor={color.textFaint}
              accessibilityLabel="Buscar actividad"
              autoCorrect={false}
            />
            {catalog.length === 0 ? (
              <Text style={styles.muted}>Abre Comida con señal una vez para bajar la lista.</Text>
            ) : null}
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {shown.map((a) => (
                <Pressable
                  key={a.code}
                  onPress={() => {
                    haptic.step();
                    setPicked(a);
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.listRow, pressed && styles.pressed]}
                >
                  <Text style={styles.listName}>{a.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        ) : (
          <>
            <Text style={styles.sheetTitle}>{picked.name}</Text>
            <View style={styles.stepper}>
              <PressScale
                onPress={() => {
                  haptic.step();
                  setMinutes((m) => Math.max(5, m - 5));
                }}
                accessibilityRole="button"
                accessibilityLabel="5 minutos menos"
                style={styles.stepBtn}
              >
                <Text style={styles.stepText}>−</Text>
              </PressScale>
              <View style={styles.center}>
                <Text style={styles.big}>{minutes}</Text>
                <Text style={styles.muted}>minutos</Text>
              </View>
              <PressScale
                onPress={() => {
                  haptic.step();
                  setMinutes((m) => Math.min(600, m + 5));
                }}
                accessibilityRole="button"
                accessibilityLabel="5 minutos más"
                style={styles.stepBtn}
              >
                <Text style={styles.stepText}>+</Text>
              </PressScale>
            </View>
            <View style={styles.row}>
              <PressScale
                onPress={() => setPicked(null)}
                accessibilityRole="button"
                containerStyle={styles.grow}
                style={styles.secondary}
              >
                <Text style={styles.secondaryText}>Otra actividad</Text>
              </PressScale>
              <PressScale
                onPress={() => save(close)}
                accessibilityRole="button"
                containerStyle={styles.grow}
                style={styles.primary}
              >
                <Text style={styles.primaryText}>GUARDAR</Text>
              </PressScale>
            </View>
          </>
        )
      }
    </Sheet>
  );
}

// ── Micronutrientes ──────────────────────────────────────────────────────────

/** Referencias para un adulto (valores de etiqueta). Solo orientan. */
type MicroKey = keyof Omit<MicrosOut, 'mealsWithData'>;
const MICRO_ROWS: { key: MicroKey; label: string; unit: string; ref: string }[] = [
  { key: 'fiberG', label: 'Fibra', unit: 'g', ref: '25–38 g' },
  { key: 'calciumMg', label: 'Calcio', unit: 'mg', ref: '1000 mg' },
  { key: 'ironMg', label: 'Hierro', unit: 'mg', ref: '8–18 mg' },
  { key: 'vitaminCMg', label: 'Vitamina C', unit: 'mg', ref: '75–90 mg' },
  { key: 'sodiumMg', label: 'Sodio', unit: 'mg', ref: 'menos de 2300 mg' },
];

export function MicrosCard({ micros, meals }: { micros: MicrosOut; meals: number }) {
  if (micros.mealsWithData === 0) return null;
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="leaf-outline" size={18} color={color.accent} />
        <Text style={styles.title}>Micronutrientes</Text>
      </View>
      {MICRO_ROWS.map((r) => (
        <View key={r.key} style={styles.microRow}>
          <Text style={styles.listName}>{r.label}</Text>
          <Text style={styles.value}>
            {micros[r.key]} {r.unit}
          </Text>
          <Text style={[styles.muted, styles.microRef]}>{r.ref}</Text>
        </View>
      ))}
      {micros.mealsWithData < meals ? (
        <Text style={styles.muted}>
          Con dato: {micros.mealsWithData} de {meals} comidas. El total es "al menos".
        </Text>
      ) : null}
    </View>
  );
}

// ── Ayuno ────────────────────────────────────────────────────────────────────

const GOALS = [12, 14, 16, 18];

export function FastingCard({
  current,
  onStart,
  onEnd,
}: {
  current: FastingIO | null;
  onStart: (goalHours: number) => void;
  onEnd: (f: FastingIO) => void;
}) {
  const [goal, setGoal] = useState(16);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!current) return;
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, [current]);

  const elapsed = current ? fastElapsed(current.startedAt, now) : null;
  const pct = current && elapsed ? Math.min(1, elapsed.ms / (current.goalHours * 3_600_000)) : 0;

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Ionicons name="timer-outline" size={18} color={color.accent} />
        <Text style={styles.title}>Ayuno</Text>
        {current && elapsed ? (
          <Text style={styles.value}>
            {elapsed.hours} h {String(elapsed.minutes).padStart(2, '0')} min
            <Text style={styles.muted}> / {current.goalHours} h</Text>
          </Text>
        ) : null}
      </View>
      {current ? (
        <>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct * 100}%` }]} />
          </View>
          <PressScale
            onPress={() => {
              haptic.success();
              onEnd(current);
            }}
            accessibilityRole="button"
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>
              {pct >= 1 ? 'Terminar: ¡meta cumplida!' : 'Terminar ayuno'}
            </Text>
          </PressScale>
        </>
      ) : (
        <>
          <View style={styles.row}>
            {GOALS.map((h) => (
              <Chip
                key={h}
                label={`${h} h`}
                active={goal === h}
                onPress={() => {
                  haptic.step();
                  setGoal(h);
                }}
              />
            ))}
          </View>
          <PressScale
            onPress={() => {
              haptic.commit();
              onStart(goal);
            }}
            accessibilityRole="button"
            style={styles.secondary}
          >
            <Text style={styles.secondaryText}>Empezar ayuno de {goal} h</Text>
          </PressScale>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    gap: space.sm,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { color: color.text, fontSize: 15, fontWeight: '600', flex: 1 },
  value: {
    color: color.text,
    fontSize: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  muted: { color: color.textMuted, fontSize: 13, fontWeight: '400' },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.n900,
    overflow: 'hidden',
  },
  fill: { height: 6, borderRadius: 3, backgroundColor: color.accent },
  row: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  grow: { flex: 1 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  off: { opacity: 0.3 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.border,
  },
  listName: { color: color.text, fontSize: 15, flex: 1 },
  microRow: { flexDirection: 'row', alignItems: 'baseline', gap: space.sm },
  microRef: { width: 112, textAlign: 'right' },
  pressed: { backgroundColor: color.rowHighlight },
  link: { color: color.accent, fontSize: 13, paddingVertical: space.xs },
  sheetTitle: {
    color: color.text,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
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
  list: { maxHeight: 320 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.lg,
  },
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
  center: { alignItems: 'center', minWidth: 90 },
  big: {
    color: color.text,
    fontSize: 34,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  secondary: {
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: color.border,
  },
  secondaryText: { color: color.text, fontSize: 13 },
  primary: {
    backgroundColor: color.accent,
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: radius.chip,
  },
  primaryText: {
    color: color.onAccent,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 2.4,
  },
});
