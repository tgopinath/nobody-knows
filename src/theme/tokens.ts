// Design tokens — single source for every screen and component.
export const palette = {
  dark: {
    bg: '#0D0D12',
    bgElevated: '#171720',
    card: '#20202B',
    cardPressed: '#2A2A38',
    accent: '#9B7CFF',
    accentSoft: 'rgba(155,124,255,0.16)',
    accent2: '#FF79A8',
    accent2Soft: 'rgba(255,121,168,0.16)',
    success: '#49D6A0',
    successSoft: 'rgba(73,214,160,0.16)',
    danger: '#FF6B6B',
    text: '#FFFFFF',
    textMuted: '#A4A4B5',
    textFaint: '#6E6E80',
    border: '#30303D',
    overlay: 'rgba(5,5,10,0.72)',
    onAccent: '#0D0D12',
  },
  light: {
    bg: '#F6F5FB',
    bgElevated: '#FFFFFF',
    card: '#FFFFFF',
    cardPressed: '#EFECF9',
    accent: '#7A5CF0',
    accentSoft: 'rgba(122,92,240,0.12)',
    accent2: '#E0497F',
    accent2Soft: 'rgba(224,73,127,0.12)',
    success: '#1FA97A',
    successSoft: 'rgba(31,169,122,0.12)',
    danger: '#D64545',
    text: '#14141B',
    textMuted: '#5D5D70',
    textFaint: '#8E8EA0',
    border: '#E2E0EC',
    overlay: 'rgba(20,20,27,0.5)',
    onAccent: '#FFFFFF',
  },
} as const;

export type ColorScheme = keyof typeof palette;
export type Colors = { [K in keyof (typeof palette)['dark']]: string };

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, xxl: 28, pill: 999 } as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  black: 'Inter_800ExtraBold',
} as const;

export const type = {
  display: { fontFamily: font.black, fontSize: 34, lineHeight: 40, letterSpacing: -0.8 },
  question: { fontFamily: font.bold, fontSize: 26, lineHeight: 32, letterSpacing: -0.5 },
  title: { fontFamily: font.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  headline: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 22 },
  caption: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
  micro: { fontFamily: font.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8, textTransform: 'uppercase' as const },
  percent: { fontFamily: font.black, fontSize: 56, lineHeight: 60, letterSpacing: -2 },
} as const;

export const shadow = {
  card: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  glow: { shadowColor: '#9B7CFF', shadowOpacity: 0.45, shadowRadius: 24, shadowOffset: { width: 0, height: 0 }, elevation: 10 },
} as const;

export const motion = { fast: 160, base: 260, slow: 420, reveal: 900, splash: 1600 } as const;

export const breakpoints = { compact: 360, regular: 400, tablet: 600 } as const;
export const MAX_CONTENT_WIDTH = 560;
export const TOUCH_MIN = 48;
