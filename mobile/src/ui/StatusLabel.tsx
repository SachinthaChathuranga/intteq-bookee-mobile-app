import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { AppText } from '../components/AppText';
import { useTheme } from '../theme/ThemeProvider';
import { radius, withAlpha } from './tokens';

export type StatusTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'primary'
  | 'purple'
  | 'muted';

/**
 * Quiet, unmistakable read-only status indicator (colored dot + plain text).
 * Deliberately styled with NO solid button fill or pill border so users never
 * mistake a status label (e.g. "Open Today", "Approved") for a tappable button.
 */
export function StatusDotLabel({
  label,
  tone = 'muted',
  onDark = false,
  size = 'sm',
}: {
  label: string;
  tone?: StatusTone;
  onDark?: boolean;
  size?: 'xs' | 'sm';
}) {
  const { colors } = useTheme();

  const dotColor =
    tone === 'success'
      ? colors.success
      : tone === 'warning'
        ? colors.warning
        : tone === 'danger'
          ? colors.danger
          : tone === 'info'
            ? colors.info
            : tone === 'primary'
              ? colors.primary
              : tone === 'purple'
                ? colors.purple
                : colors.textMuted;

  const textColor = onDark ? colors.onInk : dotColor;

  return (
    <View style={styles.dotRow}>
      <View
        style={[
          styles.dot,
          {
            backgroundColor: dotColor,
            width: size === 'xs' ? 6 : 7,
            height: size === 'xs' ? 6 : 7,
            boxShadow: `0px 0px 0px 2.5px ${withAlpha(dotColor, onDark ? 0.35 : 0.2)}`,
          },
        ]}
      />
      <AppText
        variant="label"
        style={{
          color: textColor,
          fontSize: size === 'xs' ? 10 : 11,
          letterSpacing: 0.1,
        }}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/**
 * Flat, low-profile metadata label (e.g. "Unisex", "Men's", "Ladies", "Walk-In").
 * Uses subtle inline typography + optional small icon instead of button-like pills.
 */
export function MetaTag({
  label,
  tone = 'muted',
  icon,
  onDark = false,
}: {
  label: string;
  tone?: StatusTone;
  icon?: keyof typeof Ionicons.glyphMap;
  onDark?: boolean;
}) {
  const { colors } = useTheme();

  const fg = onDark
    ? colors.onGlassMuted
    : tone === 'success'
      ? colors.success
      : tone === 'warning'
        ? colors.warning
        : tone === 'danger'
          ? colors.danger
          : tone === 'info'
            ? colors.info
            : tone === 'primary'
              ? colors.primary
              : tone === 'purple'
                ? colors.purple
                : colors.textSecondary;

  return (
    <View style={styles.metaRow}>
      {icon ? <Ionicons name={icon} size={11} color={fg} /> : null}
      <AppText
        variant="caption"
        style={{
          color: fg,
          fontSize: 11,
          fontWeight: '600',
        }}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/**
 * Clean minimalist icon tile for services (replaces the old colored text box).
 */
export function ServiceIconTile({
  categoryId,
  iconName,
  size = 42,
}: {
  categoryId: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  size?: number;
}) {
  const { colors } = useTheme();

  const resolvedIcon: keyof typeof Ionicons.glyphMap =
    iconName ??
    (categoryId === 'cat-package'
      ? 'layers-outline'
      : categoryId === 'cat-special'
        ? 'sparkles-outline'
        : 'cut-outline');

  const toneStyle =
    categoryId === 'cat-package'
      ? {
          bg: colors.purpleLight,
          border: colors.purpleBorder,
          fg: colors.purple,
        }
      : categoryId === 'cat-special'
        ? {
            bg: colors.warningLight,
            border: colors.warningBorder,
            fg: colors.warning,
          }
        : {
            bg: colors.primaryLight,
            border: colors.primaryBorder,
            fg: colors.primary,
          };

  return (
    <View
      style={[
        styles.iconTile,
        {
          width: size,
          height: size,
          backgroundColor: toneStyle.bg,
          borderColor: toneStyle.border,
        },
      ]}
    >
      <Ionicons
        name={resolvedIcon}
        size={Math.round(size * 0.46)}
        color={toneStyle.fg}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    borderRadius: 99,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconTile: {
    borderRadius: radius.md + 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
