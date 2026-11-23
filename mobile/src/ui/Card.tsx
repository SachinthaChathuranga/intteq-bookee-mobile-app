import { type ReactNode } from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { lightImpact } from './haptics';
import { PressableScale } from './motion';
import { getShadow, radius, spacing } from './tokens';

export type CardVariant = 'elevated' | 'outlined' | 'subtle' | 'selected' | 'ink';

export interface CardProps {
  children: ReactNode;
  variant?: CardVariant;
  padding?: keyof typeof spacing | 'none' | number;
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  variant = 'elevated',
  padding = 'lg',
  onPress,
  disabled = false,
  style,
}: CardProps) {
  const { colors, gradients, scheme } = useTheme();

  const padValue =
    padding === 'none' ? 0 : typeof padding === 'number' ? padding : spacing[padding];

  const bgMap: Record<CardVariant, string> = {
    elevated: colors.card,
    outlined: colors.surface,
    subtle: colors.inputBackground,
    selected: colors.primaryLight,
    ink: colors.ink,
  };

  const borderMap: Record<CardVariant, string> = {
    elevated: scheme === 'dark' ? colors.border : 'transparent',
    outlined: colors.border,
    subtle: 'transparent',
    selected: colors.primary,
    ink: colors.inkBorder,
  };

  const borderWidth =
    variant === 'subtle'
      ? 0
      : variant === 'selected'
        ? 1.5
        : variant === 'elevated' && scheme === 'light'
          ? StyleSheet.hairlineWidth
          : 1;

  const cardStyle: StyleProp<ViewStyle> = [
    styles.base,
    {
      backgroundColor: bgMap[variant],
      borderColor: variant === 'elevated' && scheme === 'light' ? colors.divider : borderMap[variant],
      borderWidth,
      padding: padValue,
    },
    variant === 'ink' && { experimental_backgroundImage: gradients.ink },
    variant === 'elevated' ? getShadow(colors, 'sm') : undefined,
    variant === 'ink' ? getShadow(colors, 'md') : undefined,
    disabled && { opacity: 0.55 },
    style,
  ];

  if (onPress) {
    return (
      <PressableScale
        accessibilityRole="button"
        disabled={disabled}
        activeScale={0.975}
        onPress={() => {
          if (disabled) return;
          lightImpact();
          onPress();
        }}
        style={cardStyle}
      >
        {children}
      </PressableScale>
    );
  }

  return <View style={cardStyle}>{children}</View>;
}

export function SurfaceCard(props: CardProps) {
  return <Card {...props} variant={props.variant ?? 'outlined'} />;
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radius.xl,
  },
});
