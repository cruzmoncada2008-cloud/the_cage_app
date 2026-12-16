/**
 * Tokens del sistema Nocturne, portados de docs/design-tokens.json.
 *
 * Regla: ninguna pantalla escribe un color literal. Si necesitas un tono que no
 * está aquí, se añade aquí primero.
 */

import { Appearance, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

import { dark, light } from './palettes';

/**
 * Tema. Se decide UNA vez, al arrancar, y no cambia con la app abierta.
 *
 * Todas las pantallas leen estos tokens dentro de `StyleSheet.create`, que se
 * evalúa al importar. Cambiar de tema en caliente obligaría a pasar cada
 * pantalla a un hook; en vez de eso, Ajustes guarda la preferencia y recarga
 * la app. Un cambio que se hace una vez no justifica tocar treinta archivos.
 *
 * Por eso se lee con `SecureStore.getItem`, que es síncrono: hace falta antes
 * del primer render, cuando todavía no hay nada asíncrono resuelto.
 */
export type ThemePref = 'dark' | 'light' | 'system';
export const THEME_KEY = 'cage.theme';

function readThemePref(): ThemePref {
  try {
    const v = SecureStore.getItem(THEME_KEY);
    return v === 'light' || v === 'system' ? v : 'dark';
  } catch {
    return 'dark';
  }
}

export const themePref = readThemePref();
export const scheme: 'dark' | 'light' =
  themePref === 'system' ? (Appearance.getColorScheme() === 'light' ? 'light' : 'dark') : themePref;

export const palette: Record<keyof typeof dark, string> = scheme === 'light' ? light : dark;

export const color = {
  bg: palette.black,
  bgRaised: palette.raised,
  bgSunken: palette.a900,
  border: palette.n800,
  borderActive: palette.accent,
  text: palette.n200,
  textMuted: palette.n500,
  textFaint: palette.n550,
  accent: palette.accent,
  accentDim: palette.a700,
  onAccent: palette.a100,
  rowHighlight: scheme === 'light' ? 'rgba(176,42,32,0.07)' : 'rgba(224,74,58,0.08)',
  /** rowHighlight ya mezclado sobre el fondo: opaco, para lo que se desliza encima de algo. */
  rowNextSolid: scheme === 'light' ? '#f2e6de' : '#1b0f0e',
  danger: palette.a300,
  /** Fondo del corte a pantalla completa al entrar en un rol. */
  slam: palette.slam,
  /** Hueso: el botón principal sobre el rojo profundo. Claro en los dos temas. */
  bone: palette.a100,
  onBone: '#0a0a0a',
  /** Borde hueso a media opacidad: lo que se puede tocar sobre el rojo profundo. */
  boneEdge: 'rgba(247,244,236,0.35)',
  /** El check de un set hecho: hueso sobre oscuro, gris casi negro sobre claro. */
  done: scheme === 'light' ? '#2e2e2b' : palette.a100,
  onDone: scheme === 'light' ? '#f7f4ec' : '#0a0a0a',
  /** La nota fija del coach: un papel aparte, cálido, distinto de la explicación del motor. */
  pinBg: scheme === 'light' ? '#f3ead2' : '#221f18',
  pinBorder: scheme === 'light' ? '#e2d5b0' : '#3a352a',
  pinText: scheme === 'light' ? '#2e2e2b' : '#ece7db',
  /** Técnicas de intensidad (RP, DROP, MYO): amarillo de disco, aparte del rojo. */
  tech: scheme === 'light' ? '#8a6a00' : '#e3b322',
} as const;

/** Barra de estado del sistema: texto claro sobre oscuro y al revés. */
export const statusBarStyle = scheme === 'light' ? 'dark' : 'light';

/** Colores reales de los discos, por kilo. Solo para el dibujo de la barra. */
export const plate = {
  25: '#d2362c',
  20: '#2a5fb8',
  15: '#e3b322',
  10: '#2f8f4e',
  5: '#e8e4da',
  2.5: '#d2362c',
  1.25: '#a9aaad',
  steel: '#8f9094',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

export const radius = { chip: 4, card: 10, sheet: 20 } as const;

export const type = {
  display: { fontSize: 32, fontWeight: '700', letterSpacing: -0.6 },
  title: { fontSize: 22, fontWeight: '600', letterSpacing: -0.2 },
  heading: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 15, fontWeight: '400' },
  meta: { fontSize: 13, fontWeight: '400' },
  label: { fontSize: 10.5, fontWeight: '500', letterSpacing: 2.9, textTransform: 'uppercase' },
  numeric: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
} as const;

/**
 * Condensada del sistema para las cifras que se leen a un metro: la carga del
 * set activo y la cuenta atrás. Sin fuente propia: cada plataforma trae una.
 */
export const condensed = Platform.select({
  ios: { fontFamily: 'AvenirNextCondensed-Heavy' },
  default: { fontFamily: 'sans-serif-condensed', fontWeight: '700' },
}) as { fontFamily: string; fontWeight?: '700' };

/** Estilo de chip seleccionable, el patrón más repetido del prototipo. */
export function chipStyle(active: boolean) {
  return active
    ? { backgroundColor: palette.a800, borderColor: color.accent, color: palette.a100 }
    : { backgroundColor: 'transparent', borderColor: color.border, color: palette.n400 };
}
