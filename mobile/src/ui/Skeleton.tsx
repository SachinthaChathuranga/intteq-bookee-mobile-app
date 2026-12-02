import { useEffect, useState } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { radius, spacing } from './tokens';

export interface SkeletonProps {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export function Skeleton({
  width = '100%',
  height = 16,
  borderRadius = radius.sm,
  style,
}: SkeletonProps) {
  const { colors, gradients } = useTheme();
  const [layoutWidth, setLayoutWidth] = useState(0);
  const progress = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const bandWidth = layoutWidth * 0.65;

  const highlightStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (layoutWidth + bandWidth) * progress.value - bandWidth }],
  }));

  useEffect(() => {
    if (reduceMotion) return;
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration: 1450, easing: Easing.linear }), -1);
    return () => cancelAnimation(progress);
  }, [progress, reduceMotion]);

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={reduceMotion ? undefined : (event) => setLayoutWidth(event.nativeEvent.layout.width)}
      style={[{ width, height, borderRadius, backgroundColor: colors.border }, style, styles.clip]}
    >
      {!reduceMotion && layoutWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.highlight, { width: bandWidth, experimental_backgroundImage: gradients.shimmer }, highlightStyle]}
        />
      ) : null}
    </View>
  );
}

export function SkeletonCard() {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.row}>
        <Skeleton width={48} height={48} borderRadius={24} />
        <View style={styles.textStack}>
          <Skeleton width="65%" height={16} />
          <Skeleton width="42%" height={12} />
        </View>
      </View>
      <Skeleton width="100%" height={12} />
      <Skeleton width="78%" height={12} />
    </View>
  );
}

export function SkeletonListItem() {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.listItem,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Skeleton width={40} height={40} borderRadius={20} />
      <View style={styles.textStack}>
        <Skeleton width="55%" height={15} />
        <Skeleton width="35%" height={12} />
      </View>
      <Skeleton width={60} height={24} borderRadius={radius.full} />
    </View>
  );
}

export function SkeletonLoader({ count = 3 }: { count?: number }) {
  return (
    <View style={{ gap: spacing.md }}>
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonCard key={index} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  highlight: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  card: {
    padding: spacing.lg,
    borderRadius: radius.xl,
    borderWidth: 1,
    gap: spacing.md,
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  textStack: {
    flex: 1,
    gap: spacing.sm,
  },
});
