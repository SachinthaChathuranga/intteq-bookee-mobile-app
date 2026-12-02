/**
 * Raw colour palette — SINGLE SOURCE OF RAW COLOURS.
 * Do not import this file outside `src/theme/colors.ts`.
 * Components must always read semantic tokens from `useTheme().colors` / `useTheme().gradients`.
 *
 * Identity: "Royal Blue & Slate Ink" — SPEC §9.2 brand colour blue
 * with full light and dark theme support.
 */
export const palette = {
  white: '#FFFFFF',
  black: '#000000',
  transparent: 'transparent',

  // Brand — Blue (SPEC §9.2). Light uses 600, dark uses 400.
  blue50: '#EFF6FF',
  blue100: '#DBEAFE',
  blue200: '#BFDBFE',
  blue300: '#93C5FD',
  blue400: '#60A5FA',
  blue500: '#3B82F6',
  blue600: '#2563EB',
  blue700: '#1D4ED8',
  blue800: '#1E40AF',
  blue900: '#1E3A8A',
  blue950: '#172554',

  // Aliases so any token references stay consistent on Blue
  plum50: '#EFF6FF',
  plum100: '#DBEAFE',
  plum200: '#BFDBFE',
  plum300: '#93C5FD',
  plum400: '#60A5FA',
  plum500: '#3B82F6',
  plum600: '#2563EB',
  plum700: '#1D4ED8',
  plum800: '#1E40AF',
  plum900: '#1E3A8A',
  plum950: '#172554',

  azure50: '#EFF6FF',
  azure100: '#DBEAFE',
  azure200: '#BFDBFE',
  azure300: '#93C5FD',
  azure400: '#60A5FA',
  azure500: '#3B82F6',
  azure600: '#2563EB',
  azure700: '#1D4ED8',
  azure800: '#1E40AF',
  azure900: '#1E3A8A',
  azure950: '#172554',

  // Ink / Slate with a cool blue undertone
  ink950: '#020617',
  ink900: '#0F172A',
  ink850: '#162033',
  ink800: '#1E293B',
  ink750: '#283548',
  ink700: '#334155',
  ink600: '#475569',
  ink500: '#64748B',
  ink400: '#94A3B8',
  ink300: '#CBD5E1',
  ink200: '#E2E8F0',
  ink100: '#F1F5F9',

  // Light Slate surfaces
  porcelain0: '#FFFFFF',
  porcelain50: '#F8FAFC',
  porcelain75: '#F3F6FA',
  porcelain100: '#F1F5F9',
  porcelain150: '#E9EEF5',
  porcelain200: '#E2E8F0',
  porcelain300: '#CBD5E1',

  // Brass / Amber — ratings & highlights
  brass300: '#ECC866',
  brass400: '#DFAE3A',
  brass500: '#C4912A',
  brass600: '#A3741F',
  brass50: '#FDF8EC',

  // Semantic — Emerald (success / open / in service / cash)
  emerald50: '#ECFDF5',
  emerald100: '#D1FAE5',
  emerald200: '#A7F3D0',
  emerald300: '#6EE7B7',
  emerald400: '#34D399',
  emerald500: '#10B981',
  emerald600: '#059669',
  emerald700: '#047857',
  emerald800: '#065F46',

  // Semantic — Amber (warning / pending / no phone / in chair)
  amber50: '#FFFBEB',
  amber100: '#FEF3C7',
  amber200: '#FDE68A',
  amber300: '#FCD34D',
  amber400: '#FBBF24',
  amber500: '#F59E0B',
  amber600: '#D97706',
  amber700: '#B45309',
  amber800: '#92400E',

  // Semantic — Rose / Pink (danger / closed / favorite heart)
  rose50: '#FFF1F2',
  rose100: '#FFE4E6',
  rose200: '#FECDD3',
  rose400: '#FB7185',
  rose500: '#F43F5E',
  rose600: '#E11D48',
  rose700: '#BE123C',
  pink600: '#DB2777',
  pink800: '#9D174D',

  // Semantic — Sky (info / Men's audience / Barber role pill)
  sky50: '#F0F9FF',
  sky200: '#BAE6FD',
  sky400: '#38BDF8',
  sky600: '#0284C7',
  sky700: '#0369A1',
  sky900: '#0C4A6E',

  // Semantic — Indigo/Cyan accent for secondary badges (replacing purple with deep blue/indigo)
  purple50: '#EEF2FF',
  purple200: '#C7D2FE',
  purple400: '#818CF8',
  purple600: '#4F46E5',
  purple700: '#4338CA',
  purple950: '#1E1B4B',

  // Alpha tints & overlays
  inkAlpha0: 'rgba(2, 6, 23, 0)',
  slateAlpha05: 'rgba(15, 23, 42, 0.05)',
  slateAlpha09: 'rgba(15, 23, 42, 0.09)',
  slateAlpha12: 'rgba(30, 41, 82, 0.12)',
  blackAlpha20: 'rgba(0, 0, 0, 0.20)',
  blackAlpha32: 'rgba(0, 0, 0, 0.32)',
  porcelainAlpha0: 'rgba(248, 250, 252, 0)',
  inkAlpha20: 'rgba(2, 6, 23, 0.20)',
  inkAlpha45: 'rgba(2, 6, 23, 0.50)',
  inkAlpha60: 'rgba(2, 6, 23, 0.65)',
  inkAlpha72: 'rgba(2, 6, 23, 0.78)',
  inkAlpha88: 'rgba(2, 6, 23, 0.90)',
  whiteAlpha05: 'rgba(255, 255, 255, 0.05)',
  whiteAlpha08: 'rgba(255, 255, 255, 0.10)',
  whiteAlpha14: 'rgba(255, 255, 255, 0.15)',
  whiteAlpha22: 'rgba(255, 255, 255, 0.22)',
  whiteAlpha42: 'rgba(255, 255, 255, 0.42)',
  whiteAlpha72: 'rgba(255, 255, 255, 0.72)',
  whiteAlpha86: 'rgba(255, 255, 255, 0.90)',
  azureAlpha10: 'rgba(37, 99, 235, 0.10)',
  azureAlpha16: 'rgba(96, 165, 250, 0.18)',
  azureAlpha30: 'rgba(96, 165, 250, 0.34)',
  emeraldAlpha16: 'rgba(16, 185, 129, 0.18)',
  emeraldAlpha30: 'rgba(16, 185, 129, 0.34)',
  amberAlpha16: 'rgba(245, 158, 11, 0.18)',
  amberAlpha30: 'rgba(245, 158, 11, 0.34)',
  roseAlpha16: 'rgba(244, 63, 94, 0.18)',
  roseAlpha30: 'rgba(244, 63, 94, 0.34)',
  skyAlpha16: 'rgba(14, 165, 233, 0.18)',
  skyAlpha30: 'rgba(14, 165, 233, 0.34)',
  purpleAlpha16: 'rgba(79, 70, 229, 0.18)',
  purpleAlpha30: 'rgba(79, 70, 229, 0.34)',
  brassAlpha16: 'rgba(223, 174, 58, 0.18)',
} as const;
