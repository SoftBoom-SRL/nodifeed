import { useColorScheme } from 'react-native';

const light = { bg: '#ffffff', ink: '#0c0d0c', soft: '#5a605c', line: '#dcdfdd', fill: '#f1f3f2', danger: '#b3261e' };
const dark: typeof light = { bg: '#0c0d0c', ink: '#f3f6f4', soft: '#a5ada8', line: '#2c302e', fill: '#1b1e1c', danger: '#ffb4ab' };

export const useTheme = () => (useColorScheme() === 'dark' ? dark : light);

/** Il testo sulle tinte delle persone, che restano chiare anche con il tema scuro. */
export const ON_TINT = '#0c0d0c';
export const ON_TINT_SOFT = '#c4cbc7';

const TINTS = ['#b8f5d0', '#ffcdbd', '#cdd3ff', '#ffe29a', '#bfe9ff', '#f6c9ee'];

/** Ogni persona ha sempre la stessa tinta. */
export function tint(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

export const font = {
  body: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  bold: 'Inter_600SemiBold',
  title: 'SpaceGrotesk_700Bold',
};
