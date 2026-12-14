/**
 * Tendencia: el peso registrado y el promedio semanal de kcal y proteína.
 *
 * Barras hechas con `View` (sin librería de gráficos), como el resto de las
 * gráficas de la app. Necesita señal: sin ella no se pinta nada.
 */

import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { listWeights, nutritionTrend } from '@/api/endpoints';
import type { TrendWeekOut, WeightOut } from '@/api/types';
import { barIn } from '@/lib/motion';
import { localDay } from '@/lib/nutrition';
import { useRemote } from '@/lib/remote';
import { color, palette, radius, space } from '@/theme/tokens';

const HEIGHT = 72;

export function TrendView({ athleteId }: { athleteId: string }) {
  const remote = useRemote<{ weights: WeightOut[]; weeks: TrendWeekOut[] }>(
    useCallback(async () => {
      const [weights, weeks] = await Promise.all([
        listWeights(athleteId, 12),
        nutritionTrend(athleteId, localDay(), 8),
      ]);
      // El servidor da los pesos del más nuevo al más viejo.
      return { weights: [...weights].reverse(), weeks };
    }, [athleteId]),
    [athleteId],
  );

  if (remote.error) return <Text style={styles.help}>{remote.error}</Text>;
  if (!remote.data) return <Text style={styles.help}>Cargando…</Text>;
  const { weights, weeks } = remote.data;

  return (
    <View style={styles.wrap}>
      <Chart
        title="Peso (kg)"
        values={weights.map((w) => w.kg)}
        labels={weights.map((w) => w.measuredOn.slice(5))}
        relative
        empty="Todavía no hay pesos registrados."
      />
      <Chart
        title="kcal promedio por semana"
        values={weeks.map((w) => w.avgKcal)}
        labels={weeks.map((w) => w.weekStart.slice(5))}
        empty="Sin comidas en estas semanas."
      />
      <Chart
        title="Proteína promedio por semana (g)"
        values={weeks.map((w) => w.avgProteinG)}
        labels={weeks.map((w) => w.weekStart.slice(5))}
        empty="Sin comidas en estas semanas."
      />
      <Text style={styles.help}>Los promedios solo cuentan los días con comida apuntada.</Text>
    </View>
  );
}

/**
 * `relative`: las barras arrancan un poco debajo del mínimo, no de cero. Para
 * el peso, donde lo que importa es si sube o baja medio kilo.
 */
function Chart({
  title,
  values,
  labels,
  relative = false,
  empty,
}: {
  title: string;
  values: (number | null)[];
  labels: string[];
  relative?: boolean;
  empty: string;
}) {
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.help}>{empty}</Text>
      </View>
    );
  }
  const max = Math.max(...nums);
  const floor = relative ? Math.min(...nums) - 1 : 0;
  const last = nums.at(-1);
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.value}>{last === undefined ? '' : Math.round(last * 10) / 10}</Text>
      </View>
      <View style={styles.bars}>
        {values.map((v, i) => (
          <View key={`${labels[i]}-${i}`} style={styles.col}>
            <Animated.View
              entering={barIn(i)}
              style={[
                styles.bar,
                i === values.length - 1 && styles.barLast,
                { height: v === null ? 2 : Math.max(2, ((v - floor) / (max - floor || 1)) * HEIGHT) },
              ]}
            />
            <Text style={styles.label}>{labels[i]}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.md },
  card: {
    padding: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.border,
    gap: space.sm,
  },
  head: { flexDirection: 'row', alignItems: 'baseline' },
  title: { color: color.text, fontSize: 14, fontWeight: '600', flex: 1 },
  value: { color: color.accent, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: HEIGHT + 16 },
  col: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  bar: { width: '70%', borderRadius: 3, backgroundColor: palette.n800, transformOrigin: 'bottom' },

  barLast: { backgroundColor: color.accent },
  label: { color: color.textMuted, fontSize: 9, fontVariant: ['tabular-nums'] },
  help: { color: color.textMuted, fontSize: 13 },
});
