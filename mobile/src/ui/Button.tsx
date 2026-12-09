import { Ionicons } from '@expo/vector-icons';
import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { AppText } from '../components/AppText';
import { useTheme } from '../theme/ThemeProvider';
import { lightImpact } from './haptics';
import { PressableScale } from './motion';
import { getShadow, getTintedShadow, radius, spacing } from './tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  leftIcon?: ReactNode | keyof typeof Ionicons.glyphMap;
  rightIcon?: ReactNode | keyof typeof Ionicons.glyphMap;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  leftIcon,
  rightIcon,
  fullWidth = true,
  style,
}: ButtonProps) {
  const { colors, gradients } = useTheme();
  const isDisabled = disabled || loading;

  const handlePress = () => {
    if (isDisabled) return;
    lightImpact();
    onPress();
  };

  const bgMap: Record<ButtonVariant, string> = {
    primary: colors.primary,
    secondary: colors.surface,
    ghost: colors.transparent,
    danger: colors.danger,
    subtle: colors.primaryLight,
  };

  const textMap: Record<ButtonVariant, string> = {
    primary: colors.onPrimary,
    secondary: colors.text,
    ghost: colors.primary,
    danger: colors.onPrimary,
    subtle: colors.primary,
  };

  const borderMap: Record<ButtonVariant, string> = {
    primary: colors.primary,
    secondary: colors.border,
    ghost: colors.transparent,
    danger: colors.danger,
    subtle: colors.primaryBorder,
  };

  const sizeStyles: Record<ButtonSize, ViewStyle> = {
    sm: { minHeight: 44, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radius.md },
    md: { minHeight: 50, paddingVertical: spacing.sm + 2, paddingHorizontal: spacing.lg, borderRadius: radius.lg - 2 },
    lg: { minHeight: 56, paddingVertical: spacing.md, paddingHorizontal: spacing.xl, borderRadius: radius.lg },
  };

  const iconSize = size === 'sm' ? 16 : size === 'lg' ? 20 : 18;
  const textColor = textMap[variant];

  const renderIcon = (icon: ReactNode | keyof typeof Ionicons.glyphMap | undefined) => {
    if (!icon) return null;
    if (typeof icon === 'string') {
      return <Ionicons name={icon as keyof typeof Ionicons.glyphMap} size={iconSize} color={textColor} />;
    }
    return icon;
  };

  return (
    <PressableScale
      containerStyle={[fullWidth && styles.fullWidth, style]}
      activeScale={0.965}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      onPress={handlePress}
      disabled={isDisabled}
      style={[
        styles.base,
        sizeStyles[size],
        fullWidth && styles.fullWidth,
        {
          backgroundColor: bgMap[variant],
          borderColor: borderMap[variant],
          borderWidth: variant === 'ghost' ? 0 : 1,
          opacity: isDisabled ? 0.45 : 1,
        },
        variant === 'primary' && !isDisabled
          ? [
              { experimental_backgroundImage: gradients.brand, borderTopColor: colors.highlightBorder },
              getTintedShadow(colors.primary, 'sm'),
            ]
          : undefined,
        variant === 'danger' && !isDisabled ? getTintedShadow(colors.danger, 'sm') : undefined,
        variant === 'secondary' && !isDisabled ? getShadow(colors, 'sm') : undefined,
      ]}
    >
      {loading ? (
        <Animated.View key="loading" entering={ZoomIn.duration(180)} exiting={ZoomOut.duration(120)}>
          <ActivityIndicator color={textColor} size="small" />
        </Animated.View>
      ) : (
        <Animated.View
          key="content"
          entering={FadeIn.duration(180)}
          exiting={FadeOut.duration(100)}
          style={styles.content}
        >
          {leftIcon ? <View style={styles.iconSlot}>{renderIcon(leftIcon)}</View> : null}
          <AppText
            variant="button"
            style={[
              styles.buttonLabel,
              { color: textColor },
              size === 'sm' && { fontSize: 13, lineHeight: 18 },
              size === 'lg' && { fontSize: 16, lineHeight: 22 },
            ]}
            numberOfLines={2}
          >
            {label}
          </AppText>
          {rightIcon ? <View style={styles.iconSlot}>{renderIcon(rightIcon)}</View> : null}
        </Animated.View>
      )}
    </PressableScale>
  );
}

export function PrimaryButton(props: Omit<ButtonProps, 'variant'>) {
  return <Button {...props} variant="primary" />;
}

export function SecondaryButton(props: Omit<ButtonProps, 'variant'>) {
  return <Button {...props} variant="secondary" />;
}

export function TextButton(props: Omit<ButtonProps, 'variant'>) {
  return <Button {...props} variant="ghost" fullWidth={props.fullWidth ?? false} />;
}

export interface IconButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'surface' | 'subtle' | 'primary' | 'ghost' | 'danger';
  disabled?: boolean;
  accessibilityLabel?: string;
  badgeCount?: number;
  style?: StyleProp<ViewStyle>;
}

export function IconButton({
  icon,
  onPress,
  size = 'md',
  variant = 'surface',
  disabled = false,
  accessibilityLabel,
  badgeCount,
  style,
}: IconButtonProps) {
  const { colors } = useTheme();
  const dim = size === 'sm' ? 34 : size === 'lg' ? 48 : 40;
  const iconSize = size === 'sm' ? 17 : size === 'lg' ? 22 : 20;

  const bgMap = {
    surface: colors.surface,
    subtle: colors.inputBackground,
    primary: colors.primary,
    ghost: colors.transparent,
    danger: colors.dangerLight,
  };

  const iconColorMap = {
    surface: colors.text,
    subtle: colors.textSecondary,
    primary: colors.onPrimary,
    ghost: colors.text,
    danger: colors.danger,
  };

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? icon}
      disabled={disabled}
      activeScale={0.88}
      containerStyle={style}
      onPress={() => {
        if (disabled) return;
        lightImpact();
        onPress();
      }}
      style={[
        styles.iconButton,
        {
          width: dim,
          height: dim,
          borderRadius: dim / 2,
          backgroundColor: bgMap[variant],
          borderColor: colors.border,
          borderWidth: variant === 'surface' ? 1 : 0,
          opacity: disabled ? 0.45 : 1,
        },
        variant === 'surface' && !disabled ? getShadow(colors, 'sm') : undefined,
        variant === 'primary' && !disabled ? getTintedShadow(colors.primary, 'sm') : undefined,
      ]}
    >
      <Ionicons name={icon} size={iconSize} color={iconColorMap[variant]} />
      {badgeCount && badgeCount > 0 ? (
        <Animated.View
          entering={ZoomIn.springify().damping(12)}
          style={[styles.badgeDot, { backgroundColor: colors.danger, borderColor: colors.surface }]}
        >
          <AppText variant="label" style={{ color: colors.onPrimary, fontSize: 10, lineHeight: 12 }}>
            {badgeCount > 9 ? '9+' : badgeCount}
          </AppText>
        </Animated.View>
      ) : null}
    </PressableScale>
  );
}

export interface FloatingActionButtonProps {
  icon?: keyof typeof Ionicons.glyphMap;
  label?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export function FloatingActionButton({
  icon = 'add',
  label,
  onPress,
  style,
}: FloatingActionButtonProps) {
  const { colors, gradients } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? icon}
      onPress={() => {
        lightImpact();
        onPress();
      }}
      style={({ pressed }) => [
        styles.fab,
        getTintedShadow(colors.primary, 'md'),
        {
          backgroundColor: colors.primary,
          experimental_backgroundImage: gradients.brand,
          paddingHorizontal: label ? spacing.lg : 0,
          width: label ? undefined : 56,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        },
        style,
      ]}
    >
      <Ionicons name={icon} size={24} color={colors.onPrimary} />
      {label ? (
        <AppText variant="button" style={{ color: colors.onPrimary }}>
          {label}
        </AppText>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  fullWidth: {
    width: '100%',
  },
  content: {
    minWidth: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  buttonLabel: {
    flexShrink: 1,
    textAlign: 'center',
  },
  iconSlot: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  fab: {
    position: 'absolute',
    bottom: spacing.xl,
    right: spacing.lg,
    height: 56,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    zIndex: 20,
  },
});
