import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import {
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { lightImpact } from './haptics';
import { spacing, typography } from './tokens';

export interface ListItemProps {
  title: string;
  subtitle?: string | null;
  leading?: ReactNode;
  left?: ReactNode;
  trailing?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  showChevron?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function ListItem({
  title,
  subtitle,
  leading,
  left,
  trailing,
  right,
  onPress,
  showChevron,
  style,
}: ListItemProps) {
  const { colors } = useTheme();

  const handlePress = () => {
    if (onPress) {
      lightImpact();
      onPress();
    }
  };

  const leadNode = leading ?? left;
  const trailNode = trailing ?? right;
  const hasChevron = showChevron !== undefined ? showChevron : Boolean(onPress);

  const content = (
    <View style={[styles.inner, style]}>
      {leadNode ? <View style={styles.leading}>{leadNode}</View> : null}
      <View style={styles.textContainer}>
        <Text style={[typography.bodyBold, { color: colors.text }]}>{title}</Text>
        {subtitle ? (
          <Text style={[typography.caption, { color: colors.textMuted }]}>{subtitle}</Text>
        ) : null}
      </View>
      {trailNode ? <View style={styles.trailing}>{trailNode}</View> : null}
      {hasChevron ? (
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} style={styles.chevron} />
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={handlePress}
        style={({ pressed }) => [
          styles.pressable,
          {
            backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
          },
        ]}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  pressable: {
    borderRadius: 12,
  },
  inner: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    gap: spacing.md,
  },
  leading: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  textContainer: {
    flex: 1,
    gap: 2,
  },
  trailing: {
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  chevron: {
    marginLeft: spacing.xs,
  },
});
