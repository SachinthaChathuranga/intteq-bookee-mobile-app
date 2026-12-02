import { Platform, type TextStyle, type ViewStyle } from 'react-native';
import type { ThemeColors } from '../theme/colors';

/**
 * Spacing scale (Phase 1.3): 4, 8, 12, 16, 20, 24, 32, 40, 48
 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl_mid: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
  huge: 48,
} as const;

export const radius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  card: 16,
  pill: 9999,
  full: 9999,
} as const;

/**
 * Typography System (Phase 1.2)
 * Readable across English, Sinhala, and Tamil with balanced line heights.
 */
export const typography = {
  display: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.6,
  } satisfies TextStyle,
  largeHeading: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.5,
  } satisfies TextStyle,
  heading1: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.4,
  } satisfies TextStyle,
  heading2: {
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.3,
  } satisfies TextStyle,
  heading3: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.2,
  } satisfies TextStyle,
  // Legacy aliases for backward compatibility
  title: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.4,
  } satisfies TextStyle,
  heading: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '600',
    letterSpacing: -0.2,
  } satisfies TextStyle,
  bodyLarge: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
  } satisfies TextStyle,
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  } satisfies TextStyle,
  bodyBold: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
  } satisfies TextStyle,
  bodySmall: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '400',
  } satisfies TextStyle,
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
  } satisfies TextStyle,
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.3,
  } satisfies TextStyle,
  button: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: 0.15,
  } satisfies TextStyle,
  numeric: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.3,
  } satisfies TextStyle,
} as const;

export function getShadow(colors: ThemeColors, level: 'sm' | 'md' | 'lg' = 'sm'): ViewStyle {
  if (Platform.OS === 'android' && Platform.Version < 28) {
    const elevationMap = { sm: 2, md: 4, lg: 8 };
    return { elevation: elevationMap[level] };
  }

  // Layered shadow: crisp contact edge + soft, diffuse ambient falloff.
  const ambient = {
    sm: '0px 4px 14px -4px',
    md: '0px 10px 24px -8px',
    lg: '0px 18px 40px -12px',
  }[level];

  return {
    boxShadow: `0px 1px 2px ${colors.shadowContact}, ${ambient} ${colors.shadowAmbient}`,
  };
}

/** Converts a `#RRGGBB` colour to `rgba()` with the given alpha (falls back to the input). */
export function withAlpha(color: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (!match) return color;
  const n = parseInt(match[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Soft coloured glow for brand / status surfaces (e.g. primary buttons, selected chips). */
export function getTintedShadow(color: string, level: 'sm' | 'md' = 'sm'): ViewStyle {
  if (Platform.OS === 'android' && Platform.Version < 28) {
    return { elevation: level === 'sm' ? 2 : 4 };
  }
  const spec = level === 'sm' ? '0px 6px 14px -6px' : '0px 12px 24px -10px';
  return {
    boxShadow: `0px 1px 2px ${withAlpha(color, 0.18)}, ${spec} ${withAlpha(color, 0.55)}`,
  };
}
