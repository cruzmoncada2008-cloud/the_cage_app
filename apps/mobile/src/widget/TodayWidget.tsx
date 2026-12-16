/**
 * El widget "Entreno de hoy" de la pantalla de inicio de Android.
 *
 * No es React Native: es un árbol de vistas que `react-native-android-widget`
 * convierte en RemoteViews. Solo admite sus propios componentes (FlexWidget,
 * TextWidget...), nada de View, Text ni StyleSheet, y no hay animaciones.
 *
 * Los textos ya vienen decididos por `widgetText` (src/lib/widget.ts); aquí
 * solo se colocan. Se pinta en claro y en oscuro, y Android elige según el
 * tema del sistema.
 *
 * Con la serie a la vista y altura suficiente, lleva los − / + del peso y las
 * reps y el botón HECHO. Sus toques llegan a `taskHandler.tsx`; tocar el resto
 * abre la app.
 */

import { FlexWidget, TextWidget, type WidgetRepresentation } from 'react-native-android-widget';

import { type WidgetSnapshot, type WidgetText, widgetText } from '@/lib/widget';
import { type Hex, dark, light } from '@/theme/palettes';

/** Nombre con el que lo registra app.json. Cambiarlo borra los widgets puestos. */
export const TODAY_WIDGET = 'TodayWidget';

const PAD = 14;

/** Por debajo de esta altura (dp) no caben los − / + y el HECHO. */
const CONTROLS_MIN_HEIGHT = 190;

interface Colors {
  bg: Hex;
  border: Hex;
  text: Hex;
  muted: Hex;
  accent: Hex;
  onAccent: Hex;
  track: Hex;
}

/** Los mismos papeles que `color` de tokens.ts, en las dos paletas. */
function colorsOf(p: typeof dark | typeof light): Colors {
  return {
    bg: p.black,
    border: p.n800,
    text: p.n200,
    muted: p.n500,
    accent: p.accent,
    onAccent: p.a100,
    track: p.n800,
  };
}

export function renderTodayWidget(
  snapshot: WidgetSnapshot,
  size: { width: number; height: number },
): WidgetRepresentation {
  return {
    light: <TodayWidget snapshot={snapshot} size={size} c={colorsOf(light)} />,
    dark: <TodayWidget snapshot={snapshot} size={size} c={colorsOf(dark)} />,
  };
}

function TodayWidget({
  snapshot,
  size,
  c,
}: {
  snapshot: WidgetSnapshot;
  size: { width: number; height: number };
  c: Colors;
}) {
  const t = widgetText(snapshot);
  const barWidth = Math.max(0, Math.round(size.width - PAD * 2));
  const controls = size.height >= CONTROLS_MIN_HEIGHT ? t.controls : null;

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      accessibilityLabel={`${t.label}. ${t.title}. ${t.subtitle}`}
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: c.bg,
        borderColor: c.border,
        borderWidth: 1,
        borderRadius: 20,
        padding: PAD,
      }}
    >
      <FlexWidget
        style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <TextWidget
          text={t.label}
          maxLines={1}
          style={{ color: c.accent, fontSize: 11, fontWeight: '700', letterSpacing: 0.15 }}
        />
        {t.block !== null ? (
          <TextWidget
            text={t.block}
            maxLines={1}
            truncate="END"
            style={{ color: c.muted, fontSize: 11, marginLeft: 8 }}
          />
        ) : null}
      </FlexWidget>

      <FlexWidget style={{ width: 'match_parent', flexDirection: 'column' }}>
        <TextWidget
          text={t.title}
          maxLines={controls !== null ? 1 : 2}
          truncate="END"
          style={{ color: c.text, fontSize: 22, fontFamily: 'sans-serif-condensed', fontWeight: '700' }}
        />
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
          <TextWidget text={t.subtitle} maxLines={1} truncate="END" style={{ color: c.muted, fontSize: 13 }} />
          {t.deload ? (
            <TextWidget
              text="DELOAD"
              style={{
                color: c.muted,
                fontSize: 10,
                fontWeight: '700',
                letterSpacing: 0.15,
                borderColor: c.border,
                borderWidth: 1,
                borderRadius: 4,
                paddingHorizontal: 5,
                paddingVertical: 1,
                marginLeft: 8,
              }}
            />
          ) : null}
        </FlexWidget>
      </FlexWidget>

      {controls !== null ? <Controls controls={controls} c={c} /> : null}

      {t.progressText !== null && t.progressRatio !== null ? (
        <FlexWidget style={{ width: 'match_parent', flexDirection: 'column' }}>
          <TextWidget text={t.progressText} style={{ color: c.text, fontSize: 12, fontWeight: '600', marginBottom: 5 }} />
          <FlexWidget style={{ width: barWidth, height: 4, borderRadius: 2, backgroundColor: c.track }}>
            <FlexWidget
              style={{
                // Ni un set hecho: la barra queda vacía, sin un punto rojo engañoso.
                width: Math.round(barWidth * t.progressRatio),
                height: 4,
                borderRadius: 2,
                backgroundColor: c.accent,
              }}
            />
          </FlexWidget>
        </FlexWidget>
      ) : (
        <TextWidget
          text={snapshot.state === 'next' ? 'Toca para empezar' : ' '}
          style={{ color: c.muted, fontSize: 12 }}
        />
      )}
    </FlexWidget>
  );
}

function Controls({ controls, c }: { controls: NonNullable<WidgetText['controls']>; c: Colors }) {
  const data = controls.target;
  return (
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'column' }}>
      <FlexWidget
        style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
      >
        <Stepper value={controls.weightText} down="WEIGHT_DOWN" up="WEIGHT_UP" data={data} c={c} />
        <Stepper value={controls.repsText} down="REPS_DOWN" up="REPS_UP" data={data} c={c} />
      </FlexWidget>
      <FlexWidget
        clickAction="MARK_DONE"
        clickActionData={data}
        accessibilityLabel={`Hecho: ${controls.weightText}, ${controls.repsText}`}
        style={{
          width: 'match_parent',
          height: 40,
          marginTop: 8,
          borderRadius: 12,
          backgroundColor: c.accent,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <TextWidget
          text="✓  HECHO"
          style={{ color: c.onAccent, fontSize: 14, fontWeight: '700', letterSpacing: 0.1 }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

function Stepper({
  value,
  down,
  up,
  data,
  c,
}: {
  value: string;
  down: string;
  up: string;
  data: { exerciseId: string; index: number };
  c: Colors;
}) {
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
      <StepButton text="−" action={down} data={data} c={c} />
      <TextWidget
        text={value}
        maxLines={1}
        style={{ color: c.text, fontSize: 15, fontWeight: '700', marginHorizontal: 6 }}
      />
      <StepButton text="+" action={up} data={data} c={c} />
    </FlexWidget>
  );
}

function StepButton({
  text,
  action,
  data,
  c,
}: {
  text: string;
  action: string;
  data: { exerciseId: string; index: number };
  c: Colors;
}) {
  return (
    <FlexWidget
      clickAction={action}
      clickActionData={data}
      accessibilityLabel={text === '+' ? 'Subir' : 'Bajar'}
      style={{
        width: 34,
        height: 34,
        borderRadius: 17,
        borderColor: c.border,
        borderWidth: 1,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <TextWidget text={text} style={{ color: c.text, fontSize: 18, fontWeight: '700' }} />
    </FlexWidget>
  );
}
