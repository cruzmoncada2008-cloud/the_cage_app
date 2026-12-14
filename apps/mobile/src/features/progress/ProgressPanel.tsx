/**
 * Cuánto ha mejorado el atleta. Lo ven él (pestaña Progreso) y su coach (ficha
 * del atleta), con los mismos números.
 *
 * Tres preguntas, una forma cada una:
 *
 * - ¿Soy más fuerte? → línea del 1RM estimado de UN ejercicio, sesión a
 *   sesión, con la mejor marca y cuánto subió como número grande. Básicos y
 *   accesorios van aparte: lo que se compite no se mezcla con un curl.
 * - ¿Entreno más? → barras por semana: series efectivas y tonelaje. Dos
 *   gráficas y no una con dos ejes: miden cosas de escala distinta.
 * - ¿Qué trabajo? → series por músculo de las últimas 4 semanas.
 *
 * Sin librería de gráficas: con `View` basta, y una librería nativa (svg)
 * obligaría a instalar una APK nueva. Una serie por gráfica, en el acento;
 * tocar un punto o una barra enseña su valor encima.
 */

import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated from "react-native-reanimated";

import { getProgress } from "@/api/endpoints";
import type {
  ExerciseProgressOut,
  ProgressOut,
  WeekVolumeOut,
} from "@/api/types";
import { PressScale } from "@/components/PressScale";
import { CARD_IN, HELP_IN, barIn, barInX } from "@/lib/motion";
import { muscleLabel } from "@/lib/muscles";
import { useRemote } from "@/lib/remote";
import { type Unit, formatLoad, toDisplay } from "@/lib/units";
import { useSession } from "@/stores/session";
import { chipStyle, color, palette, radius, space } from "@/theme/tokens";

const MONTHS = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

/** "2026-11-17" → "17 nov". Sin `Date`: la fecha ya viene sin hora ni zona. */
function shortDate(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? ""}`;
}

/** Tonelaje: "12.3 t" o "27.1k lb". Los kilos sueltos no se leen a esa escala. */
function formatTonnage(kg: number, unit: Unit): string {
  const v = toDisplay(kg, unit);
  if (v < 1000) return `${Math.round(v)} ${unit}`;
  return unit === "kg"
    ? `${(v / 1000).toFixed(1)} t`
    : `${(v / 1000).toFixed(1)}k lb`;
}

function signed(n: number, suffix = ""): string {
  return `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n)}${suffix}`;
}

export function ProgressPanel({ athleteId }: { athleteId: string }) {
  const remote = useRemote<ProgressOut>(
    useCallback(() => getProgress(athleteId), [athleteId]),
    [athleteId],
  );
  const p = remote.data;

  if (p === null) {
    return (
      <View style={styles.center}>
        {remote.loading ? (
          <ActivityIndicator color={color.accent} />
        ) : (
          <Pressable onPress={remote.reload} accessibilityRole="button">
            <Text style={styles.muted}>
              {remote.offline
                ? "Sin conexión."
                : "No se pudo cargar el progreso."}{" "}
              Toca para reintentar.
            </Text>
          </Pressable>
        )}
      </View>
    );
  }

  if (p.weeks.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Todavía no hay progreso</Text>
        <Text style={styles.muted}>
          Aparece en cuanto se termine la primera sesión con sets registrados.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <ThisWeek weeks={p.weeks} />
      <Strength
        title="Fuerza · básicos"
        exercises={p.exercises.filter((e) => e.muscle === "BASICOS")}
        empty="Sin básicos con peso todavía."
      />
      <Strength
        title="Fuerza · accesorios"
        exercises={p.exercises.filter((e) => e.muscle !== "BASICOS")}
        empty="Sin accesorios con peso todavía."
      />
      <WeeklyBars
        title="Series efectivas por semana"
        weeks={p.weeks}
        value={(w) => w.hardSets}
        format={(v) => `${v} series`}
      />
      <TonnageBars weeks={p.weeks} />
      <Muscles muscles={p.muscles} />
    </View>
  );
}

/* ── Esta semana frente a la anterior ─────────────────────────────────────── */

function ThisWeek({ weeks }: { weeks: WeekVolumeOut[] }) {
  const unit = useSession((s) => s.unit);
  const now = weeks[weeks.length - 1];
  const prev = weeks.length > 1 ? weeks[weeks.length - 2] : undefined;
  if (now === undefined) return null;

  const tiles = [
    {
      label: "Sesiones",
      value: String(now.sessions),
      delta: prev ? signed(now.sessions - prev.sessions) : null,
    },
    {
      label: "Series",
      value: String(now.hardSets),
      delta: prev ? signed(now.hardSets - prev.hardSets) : null,
    },
    {
      label: "Tonelaje",
      value: formatTonnage(now.tonnageKg, unit),
      delta:
        prev && prev.tonnageKg > 0
          ? signed(
              Math.round(
                ((now.tonnageKg - prev.tonnageKg) / prev.tonnageKg) * 100,
              ),
              "%",
            )
          : null,
    },
  ];
  return (
    <View>
      <Text style={styles.sectionLabel}>Esta semana</Text>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <View key={t.label} style={styles.tile}>
            <Text style={styles.tileValue}>{t.value}</Text>
            <Text style={styles.tileLabel}>{t.label}</Text>
            {t.delta !== null ? (
              <Text style={styles.tileDelta}>{t.delta} vs anterior</Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/* ── Fuerza: 1RM estimado de un ejercicio ─────────────────────────────────── */

function Strength({
  title,
  exercises,
  empty,
}: {
  title: string;
  exercises: ExerciseProgressOut[];
  empty: string;
}) {
  const unit = useSession((s) => s.unit);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const chosen =
    exercises.find((e) => e.exerciseId === chosenId) ?? exercises[0];

  return (
    <View>
      <Text style={styles.sectionLabel}>{title} · 1RM estimado</Text>
      {chosen === undefined ? (
        <View style={styles.card}>
          <Text style={styles.muted}>
            {empty} La fuerza sale del peso y las reps de cada set.
          </Text>
        </View>
      ) : (
        <View style={styles.card}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chips}>
              {exercises.map((e) => {
                const s = chipStyle(e.exerciseId === chosen.exerciseId);
                return (
                  <PressScale
                    key={e.exerciseId}
                    onPress={() => setChosenId(e.exerciseId)}
                    accessibilityRole="button"
                    accessibilityState={{
                      selected: e.exerciseId === chosen.exerciseId,
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: s.backgroundColor,
                        borderColor: s.borderColor,
                      },
                    ]}
                  >
                    <Text style={[styles.chipText, { color: s.color }]}>
                      {e.name}
                    </Text>
                  </PressScale>
                );
              })}
            </View>
          </ScrollView>
          <StrengthChart
            key={chosen.exerciseId}
            exercise={chosen}
            unit={unit}
          />
        </View>
      )}
    </View>
  );
}

const LINE_H = 132;
const PAD = 10;

function StrengthChart({
  exercise,
  unit,
}: {
  exercise: ExerciseProgressOut;
  unit: Unit;
}) {
  const pts = exercise.points;
  const [width, setWidth] = useState(0);
  const [sel, setSel] = useState(pts.length - 1);

  const first = pts[0];
  const last = pts[pts.length - 1];
  const picked = pts[sel] ?? last;

  const geo = useMemo(() => {
    const values = pts.map((p) => p.e1rmKg);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    // Margen para que una curva plana no quede pegada al borde.
    const span = hi - lo || Math.max(hi * 0.05, 1);
    const min = lo - span * 0.15;
    const max = hi + span * 0.15;
    const inner = Math.max(width - PAD * 2, 1);
    return {
      lo,
      hi,
      xy: pts.map((p, i) => ({
        x:
          PAD + (pts.length === 1 ? inner / 2 : (i / (pts.length - 1)) * inner),
        y: PAD + (1 - (p.e1rmKg - min) / (max - min)) * (LINE_H - PAD * 2),
      })),
    };
  }, [pts, width]);

  if (first === undefined || last === undefined || picked === undefined)
    return null;
  const gain =
    Math.round(
      (toDisplay(last.e1rmKg, unit) - toDisplay(first.e1rmKg, unit)) * 10,
    ) / 10;
  const pct =
    first.e1rmKg > 0
      ? Math.round(((last.e1rmKg - first.e1rmKg) / first.e1rmKg) * 100)
      : 0;

  // Cambiar de ejercicio monta una gráfica nueva (`key` por ejercicio): entra
  // con el fundido de las tarjetas. Tocar un punto no la vuelve a montar.
  return (
    <Animated.View entering={CARD_IN}>
      <View style={styles.hero}>
        <View>
          <Text style={styles.heroValue}>
            {formatLoad(exercise.bestE1rmKg, unit)}
          </Text>
          <Text style={styles.tileLabel}>Mejor 1RM estimado</Text>
        </View>
        {pts.length > 1 ? (
          <View style={styles.heroRight}>
            <Text style={styles.heroDelta}>
              {signed(gain, ` ${unit}`)} ({signed(pct, "%")})
            </Text>
            <Text style={styles.tileLabel}>desde {shortDate(first.day)}</Text>
          </View>
        ) : null}
      </View>

      <Animated.Text key={sel} entering={HELP_IN} style={styles.readout}>
        {shortDate(picked.day)} · {formatLoad(picked.weightKg, unit)} ×{" "}
        {picked.reps} → 1RM {formatLoad(picked.e1rmKg, unit)}
        {picked.competitionE1rmKg != null && exercise.variantOf != null
          ? ` ≈ ${formatLoad(picked.competitionE1rmKg, unit)} en ${exercise.variantOf}`
          : ""}
      </Animated.Text>

      <View
        style={styles.plot}
        onLayout={(e: LayoutChangeEvent) =>
          setWidth(e.nativeEvent.layout.width)
        }
        accessible
        accessibilityLabel={`1RM estimado de ${exercise.name}: de ${formatLoad(first.e1rmKg, unit)} a ${formatLoad(last.e1rmKg, unit)} en ${pts.length} sesiones`}
      >
        <Text style={[styles.axis, { top: 0 }]}>
          {formatLoad(geo.hi, unit)}
        </Text>
        <Text style={[styles.axis, { bottom: 0 }]}>
          {formatLoad(geo.lo, unit)}
        </Text>
        {width > 0
          ? geo.xy.slice(1).map((b, i) => {
              const a = geo.xy[i];
              if (a === undefined) return null;
              const len = Math.hypot(b.x - a.x, b.y - a.y);
              return (
                <View
                  key={`s${i}`}
                  style={[
                    styles.segment,
                    {
                      left: (a.x + b.x) / 2 - len / 2,
                      top: (a.y + b.y) / 2 - 1,
                      width: len,
                      transform: [
                        { rotate: `${Math.atan2(b.y - a.y, b.x - a.x)}rad` },
                      ],
                    },
                  ]}
                />
              );
            })
          : null}
        {width > 0
          ? geo.xy.map((q, i) => (
              <Pressable
                key={`d${i}`}
                onPress={() => setSel(i)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={`Sesión del ${shortDate(pts[i]?.day ?? "")}`}
                style={[
                  styles.dot,
                  i === sel && styles.dotOn,
                  {
                    left: q.x - (i === sel ? 6 : 4),
                    top: q.y - (i === sel ? 6 : 4),
                  },
                ]}
              />
            ))
          : null}
      </View>
      <View style={styles.xLabels}>
        <Text style={styles.axisText}>{shortDate(first.day)}</Text>
        {pts.length > 1 ? (
          <Text style={styles.axisText}>{shortDate(last.day)}</Text>
        ) : null}
      </View>
    </Animated.View>
  );

}

/* ── Barras por semana ────────────────────────────────────────────────────── */

const BAR_H = 84;

function WeeklyBars({
  title,
  weeks,
  value,
  format,
}: {
  title: string;
  weeks: WeekVolumeOut[];
  value: (w: WeekVolumeOut) => number;
  format: (v: number) => string;
}) {
  const [sel, setSel] = useState(weeks.length - 1);
  const values = weeks.map(value);
  const max = Math.max(...values, 1);
  const picked = weeks[sel];
  const now = weeks.length - 1;

  return (
    <View>
      <Text style={styles.sectionLabel}>{title}</Text>
      <View style={styles.card}>
        {picked !== undefined ? (
          <Animated.Text key={sel} entering={HELP_IN} style={styles.readout}>
            Semana del {shortDate(picked.weekStart)}: {format(value(picked))}
          </Animated.Text>
        ) : null}
        <View style={styles.bars}>
          {values.map((v, i) => {
            const h = v === 0 ? 2 : Math.max(3, Math.round((v / max) * BAR_H));
            return (
            <Pressable
              key={i}
              onPress={() => setSel(i)}
              style={styles.barCol}
              accessibilityRole="button"
              accessibilityLabel={`Semana del ${shortDate(weeks[i]?.weekStart ?? "")}: ${format(v)}`}
            >
              <View style={styles.barSlot}>
                <Animated.View
                  entering={barIn(i, h)}
                  style={[
                    styles.bar,
                    {
                      height: h,
                      backgroundColor:
                        v === 0
                          ? palette.n800
                          : i === now
                            ? color.accent
                            : palette.a700,
                    },
                    i === sel && styles.barOn,
                  ]}
                />
              </View>
            </Pressable>
            );
          })}

        </View>
        <View style={styles.xLabels}>
          <Text style={styles.axisText}>
            {shortDate(weeks[0]?.weekStart ?? "")}
          </Text>
          <Text style={styles.axisText}>esta semana</Text>
        </View>
      </View>
    </View>
  );
}

function TonnageBars({ weeks }: { weeks: WeekVolumeOut[] }) {
  const unit = useSession((s) => s.unit);
  return (
    <WeeklyBars
      title="Tonelaje por semana"
      weeks={weeks}
      value={(w) => w.tonnageKg}
      format={(v) => formatTonnage(v, unit)}
    />
  );
}

/* ── Series por músculo ───────────────────────────────────────────────────── */

function Muscles({ muscles }: { muscles: ProgressOut["muscles"] }) {
  const max = Math.max(...muscles.map((m) => m.sets), 1);
  // La barra crece desde la izquierda solo si sabe su ancho en px (ver
  // `barInX`): se pinta cuando la pista ya se midió. Todas miden lo mismo.
  const [trackW, setTrackW] = useState(0);
  return (
    <View>
      <Text style={styles.sectionLabel}>
        Series por músculo · últimas 4 semanas
      </Text>
      <View style={styles.card}>
        {muscles.length === 0 ? (
          <Text style={styles.muted}>
            Solo básicos en las últimas 4 semanas.
          </Text>
        ) : (
          muscles.map((m, i) => (
            <View key={m.muscle} style={styles.hRow}>
              <Text style={styles.hLabel} numberOfLines={1}>
                {muscleLabel(m.muscle)}
              </Text>
              <View
                style={styles.hTrack}
                onLayout={(e: LayoutChangeEvent) => {
                  const w = Math.round(e.nativeEvent.layout.width);
                  if (w !== trackW) setTrackW(w);
                }}
              >
                {trackW > 0 ? (
                  <Animated.View
                    entering={barInX(i, (m.sets / max) * trackW)}
                    style={[styles.hBar, { width: (m.sets / max) * trackW }]}
                  />
                ) : null}
              </View>

              <Text style={styles.hValue}>{m.sets}</Text>
            </View>
          ))
        )}
        <Text style={styles.footnote}>
          Los básicos no cuentan: no suman a ningún músculo.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  center: { paddingVertical: space.xl, alignItems: "center" },
  muted: { color: color.textMuted, fontSize: 13, lineHeight: 18 },
  sectionLabel: {
    color: color.textMuted,
    fontSize: 10.5,
    fontWeight: "500",
    letterSpacing: 2.9,
    textTransform: "uppercase",
    marginTop: space.md,
    marginBottom: space.sm,
  },
  card: {
    backgroundColor: palette.raised,
    borderColor: color.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space.md,
    gap: space.sm,
  },
  cardTitle: { color: color.text, fontSize: 15, fontWeight: "600" },

  tiles: { flexDirection: "row", gap: space.sm },
  tile: {
    flex: 1,
    backgroundColor: palette.raised,
    borderColor: color.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space.md,
  },
  tileValue: { color: color.text, fontSize: 20, fontWeight: "700" },
  tileLabel: { color: color.textMuted, fontSize: 11.5, marginTop: 2 },
  tileDelta: { color: color.textFaint, fontSize: 11, marginTop: 4 },

  chips: { flexDirection: "row", gap: space.xs },
  chip: {
    borderWidth: 1,
    borderRadius: radius.chip,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12.5 },

  hero: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
  },
  heroRight: { alignItems: "flex-end" },
  heroValue: { color: color.text, fontSize: 26, fontWeight: "700" },
  heroDelta: { color: color.text, fontSize: 15, fontWeight: "600" },
  readout: { color: color.textMuted, fontSize: 12.5 },

  plot: { height: LINE_H, position: "relative" },
  axis: { position: "absolute", left: 0, color: color.textFaint, fontSize: 10 },
  axisText: { color: color.textFaint, fontSize: 10.5 },
  segment: {
    position: "absolute",
    height: 2,
    borderRadius: 1,
    backgroundColor: color.accent,
  },
  dot: {
    position: "absolute",
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: color.accent,
  },
  // Anillo del color de la tarjeta: separa el punto elegido de la línea.
  dotOn: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: palette.raised,
  },
  xLabels: { flexDirection: "row", justifyContent: "space-between" },

  bars: { flexDirection: "row", alignItems: "flex-end", height: BAR_H, gap: 2 },
  barCol: { flex: 1, height: BAR_H },
  barSlot: { flex: 1, justifyContent: "flex-end" },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  barOn: { borderWidth: 1, borderColor: color.text },

  hRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  hLabel: { width: 92, color: color.text, fontSize: 12.5 },
  hTrack: { flex: 1, height: 10, justifyContent: "center" },
  hBar: { height: 10, borderRadius: 4, backgroundColor: palette.a700 },


  hValue: { width: 28, textAlign: "right", color: color.text, fontSize: 12.5 },
  footnote: { color: color.textFaint, fontSize: 11, marginTop: space.xs },
});
