/**
 * Ajustes. A diferencia del prototipo, aquí son valores reales: cambiar la
 * unidad o la agresividad replantea la sesión al instante y se guarda en la
 * base local.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { reloadAppAsync } from 'expo';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import * as Updates from 'expo-updates';
import * as Notifications from 'expo-notifications';
import { scheduleAlarm } from '@/features/workout/RestTimer';
import { useApp } from '@/stores/app';
import { useAuth } from '@/stores/auth';
import { Aggressiveness, POLICY_VERSION } from '@cage/engine';
import { Screen } from '@/components/Screen';
import { Chip } from '@/components/Chip';
import { Toggle } from '@/components/Toggle';
import { Ionicons } from '@expo/vector-icons';
import { useEnter, usePop, usePressScale } from '@/lib/motion';
import { RecordsPanel } from '@/features/records/RecordsPanel';
import { useSession } from '@/stores/session';
import { THEME_KEY, type ThemePref, color, radius, space, themePref } from '@/theme/tokens';
import type { Unit } from '@/lib/units';
import { formatRest } from '@/lib/prescription';

const UNITS: { value: Unit; label: string }[] = [
  { value: 'kg', label: 'Kilogramos' },
  { value: 'lb', label: 'Libras' },
];

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'dark', label: 'Oscuro' },
  { value: 'light', label: 'Claro' },
  { value: 'system', label: 'Sistema' },
];

/** Los colores se fijan al arrancar (ver `theme/tokens.ts`): cambiar de tema es reiniciar. */
function chooseTheme(value: ThemePref) {
  if (value === themePref) return;
  SecureStore.setItem(THEME_KEY, value);
  void reloadAppAsync('Cambio de tema');
}

const AGGRESSIVENESS: Aggressiveness[] = ['Baja', 'Media', 'Alta'];

/** null = el descanso que trae cada ejercicio en el plan. */
const RESTS: (number | null)[] = [null, 45, 60, 90, 120, 150, 180, 240, 300];

const AGGRESSIVENESS_HELP: Record<Aggressiveness, string> = {
  Baja: 'Sube la carga a la mitad de ritmo. Útil si vienes de una lesión o de un parón.',
  Media: 'Un escalón de carga por cada señal de progresión. El ajuste por defecto.',
  Alta: 'Multiplica los saltos por 1.5. Solo si recuperas bien y tienes margen de técnica.',
};

export default function SettingsScreen() {
  const unit = useSession((s) => s.unit);
  const aggressiveness = useSession((s) => s.aggressiveness);
  const setUnit = useSession((s) => s.setUnit);
  const setAggressiveness = useSession((s) => s.setAggressiveness);
  const restSeconds = useSession((s) => s.restSeconds);
  const setRestSeconds = useSession((s) => s.setRestSeconds);
  const restTimer = useSession((s) => s.restTimer);
  const setRestTimer = useSession((s) => s.setRestTimer);
  const clearSession = useSession((s) => s.clearSession);
  const logout = useApp((s) => s.logout);
  const signOut = useAuth((s) => s.signOut);
  // La agresividad la decide el atleta sobre su propia recuperación; el coach
  // pauta sets, reps, carga y descanso en el plan, no esto.
  const isAthlete = useApp((s) => s.role) === 'athlete';
  const user = useAuth((s) => s.user);

  /**
   * Toques seguidos sobre la linea de version. A los cinco aparece el bloque
   * de desarrollo.
   *
   * Por que un gesto y no el rol: `clearSession` borra los sets y el feedback
   * DE ESTE TELEFONO, y esos sets ya viajaron al servidor. Un atleta que lo
   * pulse deja su movil y la base del coach contando cosas distintas. Pero
   * esconderlo por rol tampoco sirve, porque la forma normal de probar la app
   * es entrar como atleta: se esconderia justo cuando hace falta.
   *
   * Un gesto lo resuelve por los dos lados. Nadie lo encuentra sin que se lo
   * digan, y quien lo necesita lo tiene en cualquier rol y en cualquier build.
   */
  const [toquesEnVersion, setToquesEnVersion] = useState(0);
  const modoDesarrollo = __DEV__ || toquesEnVersion >= 5;

  /**
   * Cierra la sesión de verdad: revoca el refresh token en el servidor y borra
   * las credenciales del teléfono.
   *
   * NO borra la base local. Los sets que el atleta registró sin cobertura
   * siguen en la cola y tienen que sobrevivir a esto: lo que se pierde aquí es
   * la identidad, no el trabajo.
   */
  function exitRole() {
    void signOut().finally(() => {
      logout();
      router.replace('/login');
    });
  }

  function confirmClear() {
    Alert.alert(
      'Borrar la sesión',
      'Se eliminan los sets registrados y el feedback de hoy. Los ejercicios se mantienen.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Borrar', style: 'destructive', onPress: () => void clearSession() },
      ],
    );
  }

  return (
    <Screen title="AJUSTES">
      <ScrollView contentContainerStyle={styles.list}>
        <View style={styles.group}>
          <Text style={styles.groupTitle}>Unidades</Text>
          <Text style={styles.groupHelp}>
            Solo cambia lo que ves. Tu historial se guarda siempre en kilogramos.
          </Text>
          <View style={styles.options}>
            {UNITS.map((u) => (
              <Chip
                key={u.value}
                label={u.label}
                active={unit === u.value}
                onPress={() => void setUnit(u.value)}
              />
            ))}
          </View>
        </View>

        <View style={styles.group}>
          <Text style={styles.groupTitle}>Tema</Text>
          <Text style={styles.groupHelp}>
            La app se reinicia para aplicarlo. Lo que registraste no se pierde.
          </Text>
          <View style={styles.options}>
            {THEMES.map((t) => (
              <Chip
                key={t.value}
                label={t.label}
                active={themePref === t.value}
                onPress={() => chooseTheme(t.value)}
              />
            ))}
          </View>
        </View>

        {isAthlete ? (
          <View style={styles.group}>
            <View style={styles.titleRow}>
              <Text style={[styles.groupTitle, styles.titleGrow]}>Descanso entre series</Text>
              <Toggle
                value={restTimer}
                onChange={(on) => void setRestTimer(on)}
                label="Cronómetro de descanso entre series"
              />
            </View>
            <Text style={styles.groupHelp}>
              {!restTimer
                ? 'Sin cronómetro: al marcar un set pasas directo al siguiente.'
                : restSeconds === null
                  ? 'Al marcar un set salta el cronómetro con el descanso que trae cada ejercicio en tu plan.'
                  : `Al marcar un set salta el cronómetro: ${formatRest(restSeconds)} entre todas las series, sea cual sea el ejercicio.`}
            </Text>
            <Reveal open={restTimer}>
              <View style={styles.options}>
                {RESTS.map((r) => (
                  <Chip
                    key={String(r)}
                    label={r === null ? 'Lo del plan' : formatRest(r)}
                    active={restSeconds === r}
                    onPress={() => void setRestSeconds(r)}
                  />
                ))}
              </View>
              <RestAlarm />
            </Reveal>
          </View>
        ) : null}

        {isAthlete ? (
          <View style={styles.group}>
            <Text style={styles.groupTitle}>Agresividad del autoajuste</Text>
            <Text style={styles.groupHelp}>{AGGRESSIVENESS_HELP[aggressiveness]}</Text>
            <View style={styles.options}>
              {AGGRESSIVENESS.map((a) => (
                <Chip
                  key={a}
                  label={a}
                  active={aggressiveness === a}
                  onPress={() => void setAggressiveness(a)}
                />
              ))}
            </View>
          </View>
        ) : null}

        {isAthlete && user !== null && user !== undefined ? (
          <View style={styles.group}>
            <RecordsPanel athleteId={user.id} canEdit={false} />
          </View>
        ) : null}


        <View style={styles.group}>
          <Text style={styles.groupTitle}>Cuenta</Text>
          {user !== null && user !== undefined ? (
            <Text style={styles.groupHelp}>
              {user.displayName} · {user.email}
            </Text>
          ) : null}
          <Pressable
            onPress={exitRole}
            accessibilityRole="button"
            style={({ pressed }) => [styles.danger, pressed && styles.pressed]}
          >
            <Text style={styles.secondaryText}>Cerrar sesión</Text>
          </Pressable>
        </View>

        {modoDesarrollo ? (
          <View style={styles.group}>
            <Text style={styles.groupTitle}>Desarrollo</Text>
            <Text style={styles.groupHelp}>
              Borra los sets de este teléfono, no los del servidor. Si ya se
              sincronizaron, volverán a bajar.
            </Text>
            <Pressable
              onPress={confirmClear}
              accessibilityRole="button"
              style={({ pressed }) => [styles.danger, pressed && styles.pressed]}
            >
              <Text style={styles.dangerText}>Borrar la sesión de hoy</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.about}>
          {lineasDeVersion().map((linea, i) =>
            i === 0 ? (
              <Text
                key={linea}
                style={styles.aboutLine}
                onPress={() => setToquesEnVersion((n) => n + 1)}
                suppressHighlighting
              >
                {linea}
              </Text>
            ) : (
              <Text key={linea} style={styles.aboutLine}>
                {linea}
              </Text>
            ),
          )}
          <Text style={[styles.aboutLine, styles.copyright]}>
            © {new Date().getFullYear()} Camilo Francisco. Todos los derechos reservados.
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

/**
 * El aviso al acabar el descanso: es lo que suena con el teléfono bloqueado.
 *
 * El permiso se pedía solo dentro del cronómetro y solo la primera vez: quien
 * no lo vio o dijo que no se quedaba sin aviso y sin forma de arreglarlo.
 * Aquí se ve el estado, se activa, y se puede probar.
 */
function RestAlarm() {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [canAsk, setCanAsk] = useState(true);
  const [testing, setTesting] = useState(false);
  // Al cambiar el estado (activarlos) el bloque entra de nuevo y la campana rebota.
  const enter = useEnter(granted, { y: 10 });
  const bellPop = usePop(granted, 1.35);
  const press = usePressScale();
  // Durante la prueba la campana se balancea y una barra cuenta los 5 s.
  const ring = useRef(new Animated.Value(0)).current;
  const countdown = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!testing) {
      ring.stopAnimation();
      ring.setValue(0);
      return;
    }
    countdown.setValue(0);
    Animated.timing(countdown, { toValue: 1, duration: 5000, useNativeDriver: true }).start();
    const swing = Animated.loop(
      Animated.sequence([
        ...[1, -1, 0.7, -0.7, 0].map((toValue) =>
          Animated.timing(ring, { toValue, duration: 70, useNativeDriver: true }),
        ),
        Animated.delay(550),
      ]),
    );
    swing.start();
    return () => swing.stop();
  }, [testing, ring, countdown]);

  useEffect(() => {
    const check = () =>
      Notifications.getPermissionsAsync()
        .then((p) => {
          setGranted(p.granted);
          setCanAsk(p.canAskAgain);
        })
        .catch(() => {});
    void check();
    // Al volver de los ajustes del sistema, el permiso puede haber cambiado.
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void check();
    });
    return () => sub.remove();
  }, []);

  async function enable() {
    if (!canAsk) {
      void Linking.openSettings();
      return;
    }
    const p = await Notifications.requestPermissionsAsync();
    setGranted(p.granted);
    setCanAsk(p.canAskAgain);
  }

  async function test() {
    setTesting(true);
    await scheduleAlarm(5);
    setTimeout(() => setTesting(false), 5000);
  }

  if (granted === null) return null;

  return (
    <Animated.View style={[styles.alarm, enter]}>
      <View style={styles.alarmRow}>
        <Animated.View
          style={{
            transform: [
              { scale: bellPop },
              { rotate: ring.interpolate({ inputRange: [-1, 1], outputRange: ['-22deg', '22deg'] }) },
            ],
          }}
        >
          <Ionicons
            name={granted ? 'notifications' : 'notifications-off-outline'}
            size={20}
            color={granted ? color.accent : color.textFaint}
          />
        </Animated.View>
        <Text style={[styles.groupHelp, styles.titleGrow]}>
          {granted
            ? 'Avisos activados: al terminar el descanso suena y vibra aunque bloquees el teléfono.'
            : 'Avisos desactivados: el descanso solo se ve con la app abierta.'}
        </Text>
      </View>
      <Animated.View style={[styles.alarmButton, { transform: [{ scale: press.scale }] }]}>
        <Pressable
          onPress={() => void (granted ? test() : enable())}
          onPressIn={press.onPressIn}
          onPressOut={press.onPressOut}
          disabled={testing}
          accessibilityRole="button"
          style={[styles.danger, styles.alarmPress, testing && styles.pressed]}
        >
          <Text style={styles.secondaryText}>
            {granted
              ? testing
                ? 'Sonará en 5 s…'
                : 'Probar aviso'
              : canAsk
                ? 'Activar avisos'
                : 'Activar en ajustes del teléfono'}
          </Text>
          {testing ? (
            <Animated.View
              pointerEvents="none"
              style={[styles.alarmBar, { transform: [{ scaleX: countdown }] }]}
            />
          ) : null}
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Despliega o recoge su contenido: la altura se abre con un muelle y el
 * contenido baja y aparece un poco por detrás, como una cortina.
 */
function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  const anim = useRef(new Animated.Value(open ? 1 : 0)).current;
  const [height, setHeight] = useState<number | null>(null);

  useEffect(() => {
    Animated.spring(anim, {
      toValue: open ? 1 : 0,
      friction: 9,
      tension: 70,
      useNativeDriver: false,
    }).start();
  }, [open, anim]);

  return (
    <Animated.View
      pointerEvents={open ? 'auto' : 'none'}
      style={{
        overflow: 'hidden',
        // Hasta medir el contenido se deja a su altura natural.
        height:
          height === null
            ? undefined
            : anim.interpolate({ inputRange: [0, 1], outputRange: [0, height], extrapolate: 'clamp' }),
        opacity: anim.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 0.2, 1], extrapolate: 'clamp' }),
      }}
    >
      <Animated.View
        onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
        style={{
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) },
            { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1], extrapolate: 'clamp' }) },
          ],
        }}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Qué versión está corriendo este teléfono.
 *
 * Sustituye al texto de "Fase 1 / la sincronización llega en la Fase 3" que
 * vivía aquí. Ese texto describía el estado del PROYECTO, y el proyecto avanzó
 * sin que nadie se acordara de actualizarlo: acabó afirmando que los datos no
 * salían del teléfono cuando llevaban días sincronizándose. Un texto fijo sobre
 * el estado del desarrollo siempre termina mintiendo con la autoridad de venir
 * de la propia app.
 *
 * Lo que sale ahora se calcula, así que no puede quedarse viejo, y es lo que
 * de verdad hace falta cuando un atleta escribe diciendo que algo no le
 * funciona: qué versión tiene y si recogió la última actualización. Sin esto
 * hay que adivinarlo preguntando.
 */
function lineasDeVersion(): string[] {
  const version = Constants.expoConfig?.version ?? '?';
  const lineas = [
    `The Cage 2.0 · v${version}`,
    `Política del motor ${POLICY_VERSION}`,
  ];

  if (!Updates.isEnabled) {
    // Expo Go y las builds de desarrollo no reciben actualizaciones por aire.
    lineas.push('Actualizaciones por aire: desactivadas (desarrollo)');
    return lineas;
  }

  const canal = Updates.channel ?? 'sin canal';

  if (Updates.isEmbeddedLaunch) {
    lineas.push(`Versión de fábrica del APK · canal ${canal}`);
  } else {
    lineas.push(`Actualizada ${fechaCorta(Updates.createdAt)} · canal ${canal}`);
  }

  // Los ocho primeros caracteres bastan para identificar la actualización en
  // el panel de Expo, y caben en una línea.
  const id = Updates.updateId;
  if (id !== null) lineas.push(`Actualización ${id.slice(0, 8)}`);

  return lineas;
}

/** dd/mm/aaaa hh:mm, sin depender del soporte de Intl del teléfono. */
function fechaCorta(fecha: Date | null): string {
  if (fecha === null) return 'en fecha desconocida';
  const dd = (n: number) => String(n).padStart(2, '0');
  return (
    `el ${dd(fecha.getDate())}/${dd(fecha.getMonth() + 1)}/${fecha.getFullYear()}` +
    ` a las ${dd(fecha.getHours())}:${dd(fecha.getMinutes())}`
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: color.border,
    backgroundColor: color.bg,
    color: color.text,
    fontSize: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.chip,
  },
  disabled: { opacity: 0.45 },
  list: { padding: space.lg, paddingTop: 0, gap: space.xl, paddingBottom: space.xxl },
  group: { gap: space.sm },
  groupTitle: { color: color.text, fontSize: 15, fontWeight: '600' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  titleGrow: { flex: 1 },
  alarm: { gap: space.sm, marginTop: space.md },
  alarmRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  alarmButton: { alignSelf: 'flex-start' },
  alarmPress: { overflow: 'hidden' },
  // Se llena de izquierda a derecha durante los 5 s de la prueba.
  alarmBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    backgroundColor: color.accent,
    transformOrigin: 'left',
  },
  groupHelp: { color: color.textMuted, fontSize: 12, lineHeight: 18 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 2 },
  danger: {
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderWidth: 1,
    borderColor: color.border,
    borderRadius: radius.chip,
    alignSelf: 'flex-start',
  },
  dangerText: { color: color.danger, fontSize: 14, fontWeight: '500' },
  secondaryText: { color: color.text, fontSize: 14, fontWeight: '500' },
  pressed: { opacity: 0.6 },
  about: {
    gap: 4,
    paddingTop: space.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.border,
  },
  aboutLine: { color: color.textFaint, fontSize: 12, lineHeight: 18 },
  copyright: { marginTop: space.sm },
});
