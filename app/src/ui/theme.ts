import { useColorScheme } from 'react-native';

const light = {
  bg: '#dfdeea', card: '#fbfbf8', ink: '#17171c', soft: '#54535f', line: '#e2e1ea', fill: '#ecebf2', danger: '#9c2f2a',
  yes: '#2c6a4d', no: '#b04a3d', onAnswer: '#ffffff',
};
const dark: typeof light = {
  bg: '#141419', card: '#24242b', ink: '#f4f3ef', soft: '#b5b4c0', line: '#3a3a43', fill: '#34343d', danger: '#ffb4ab',
  yes: '#8fcbab', no: '#efa293', onAnswer: '#17171c',
};

export type Theme = typeof light;
export const useTheme = () => (useColorScheme() === 'dark' ? dark : light);

/** Il testo sui colori delle persone, che restano chiari anche con il tema scuro. */
export const ON_TINT = '#17171c';

/** Un fondo smorzato e una macchia più accesa per ogni persona. */
const TINTS = [
  { bg: '#c6d1e4', spot: '#6d90c6' },
  { bg: '#eed6c9', spot: '#d17f5f' },
  { bg: '#cddccf', spot: '#74a888' },
  { bg: '#ddcfe0', spot: '#a583b0' },
  { bg: '#ece0c0', spot: '#d6aa49' },
  { bg: '#c3dade', spot: '#5a9ca8' },
];

const hash = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0);

/** Ogni persona ha sempre lo stesso colore e la stessa macchia. */
export function tint(id: string) {
  const h = hash(id);
  return { ...TINTS[h % TINTS.length], turn: h % 360 };
}

export const font = {
  body: 'Onest_400Regular',
  medium: 'Onest_500Medium',
  bold: 'Onest_600SemiBold',
  title: 'Onest_700Bold',
};
