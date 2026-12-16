/**
 * Las dos paletas de Nocturne, sin nada que dependa del arranque de la app.
 *
 * Viven aparte de `tokens.ts` porque el widget de la pantalla de inicio también
 * las usa: corre en segundo plano, sin pantallas abiertas, y pinta claro u
 * oscuro según el sistema, no según la preferencia guardada en Ajustes.
 * `tokens.ts` decide el tema al importarse; esto no decide nada.
 */

export type Hex = `#${string}`;

export const dark = {
  accent: '#e04a3a',
  accentEdge: '#c2231b',
  /** Rojo profundo del corte de entrada. Más oscuro que el acento a propósito:
   *  ocupa la pantalla entera y el acento a ese tamaño deslumbra. */
  slam: '#8e1a13',
  a100: '#f7f4ec',
  a200: '#ece7db',
  a300: '#ded6c4',
  a400: '#b8b1a0',
  a500: '#b02a20',
  a700: '#5e1a14',
  a800: '#2e2e2b',
  a900: '#191917',
  n200: '#edeae1',
  n300: '#dcd8cd',
  n400: '#b9b5a9',
  n500: '#8d8a80',
  /** Gris tenue: 4.5:1 sobre negro, sobre raised y sobre sunken. */
  n550: '#84817a',
  n600: '#6b6862',
  n700: '#4c4a45',
  n800: '#2e2e2b',
  n900: '#1b1b1a',
  black: '#0a0a0a',
  raised: '#131313',
} satisfies Record<string, Hex>;

/**
 * El claro invierte la escala de neutros con los mismos nombres: `n200` sigue
 * siendo "el texto" y `n900` "el fondo de un campo", así que cada pantalla
 * queda bien en los dos sin saber cuál está activo.
 *
 * Tres excepciones que NO se invierten porque siempre van sobre rojo o sobre
 * oscuro: `a100` (texto sobre el acento y sobre el corte), `a800` (fondo del
 * chip activo) y `slam`. El acento se oscurece: el de oscuro no llega a 4.5:1
 * sobre hueso.
 */
export const light: Record<keyof typeof dark, Hex> = {
  accent: '#b02a20',
  accentEdge: '#8e1a13',
  slam: '#8e1a13',
  a100: '#f7f4ec',
  a200: '#2e2e2b',
  a300: '#5e1a14',
  a400: '#b02a20',
  a500: '#b02a20',
  a700: '#ecd3cc',
  a800: '#2e2e2b',
  a900: '#ece7db',
  n200: '#191917',
  n300: '#2e2e2b',
  n400: '#4c4a45',
  n500: '#5c5953',
  n550: '#6b6862',
  n600: '#8d8a80',
  n700: '#b9b5a9',
  n800: '#ded6c4',
  n900: '#efebe1',
  black: '#f7f4ec',
  raised: '#ffffff',
};
