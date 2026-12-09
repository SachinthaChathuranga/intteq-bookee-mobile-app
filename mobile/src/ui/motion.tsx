import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInDown,
  FadeInRight,
  FadeInUp,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  ZoomIn,
  cancelAnimation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

/**
 * Motion tokens. Every animation in the app should draw from these so the
 * product feels like one coherent, physical system.
 */
export const motion = {
  spring: {
    /** Press feedback, toggles, small controls. */
    snappy: { damping: 18, stiffness: 320, mass: 0.6 },
    /** Indicators, sheets, larger surfaces. */
    gentle: { damping: 22, stiffness: 180, mass: 0.9 },
    /** Celebratory pops (success, counters). */
    bouncy: { damping: 11, stiffness: 220, mass: 0.7 },
  },
  duration: {
    fast: 160,
    base: 240,
    slow: 420,
  },
  /** Delay between siblings in a staggered entrance. */
  stagger: 55,
  /** Cap so long lists never wait more than ~0.5s for the last row. */
  maxStaggerIndex: 8,
  easing: Easing.bezier(0.22, 1, 0.36, 1),
} as const;

const staggerDelay = (index: number) =>
  Math.min(index, motion.maxStaggerIndex) * motion.stagger;

/* -------------------------------------------------------------------------- */
/* Entrance animations                                                        */
/* -------------------------------------------------------------------------- */

export type RevealDirection = 'up' | 'down' | 'right' | 'fade' | 'zoom';

export interface RevealProps {
  children: ReactNode;
  /** Position in a staggered group. */
  index?: number;
  /** Extra delay (ms) added on top of the stagger. */
  delay?: number;
  direction?: RevealDirection;
  style?: StyleProp<ViewStyle>;
  /** Animate layout changes (reordering, size changes) with a spring. */
  layout?: boolean;
}

/**
 * Staggered, spring-based entrance for sections and list rows.
 * Honours the OS "Reduce Motion" setting automatically.
 */
export function Reveal({
  children,
  index = 0,
  delay = 0,
  direction = 'up',
  style,
  layout = false,
}: RevealProps) {
  const d = staggerDelay(index) + delay;

  const entering = (() => {
    switch (direction) {
      case 'down':
        return FadeInUp.delay(d).springify().damping(20).stiffness(170);
      case 'right':
        return FadeInRight.delay(d).springify().damping(20).stiffness(170);
      case 'fade':
        return FadeIn.delay(d).duration(motion.duration.slow);
      case 'zoom':
        return ZoomIn.delay(d).springify().damping(16).stiffness(200);
      case 'up':
      default:
        return FadeInDown.delay(d).springify().damping(20).stiffness(170);
    }
  })().reduceMotion(ReduceMotion.System);

  return (
    <Animated.View
      entering={entering}
      exiting={FadeOut.duration(motion.duration.fast).reduceMotion(ReduceMotion.System)}
      layout={
        layout
          ? LinearTransition.springify().damping(20).stiffness(170).reduceMotion(ReduceMotion.System)
          : undefined
      }
      style={style}
    >
      {children}
    </Animated.View>
  );
}

/** Spring layout transition for lists whose items reorder or get removed. */
export const listLayout = LinearTransition.springify()
  .damping(20)
  .stiffness(170)
  .reduceMotion(ReduceMotion.System);

/* -------------------------------------------------------------------------- */
/* Press feedback                                                             */
/* -------------------------------------------------------------------------- */

export interface PressableScaleProps extends Omit<PressableProps, 'style' | 'children'> {
  children: ReactNode;
  /** Scale reached while pressed. */
  activeScale?: number;
  style?: StyleProp<ViewStyle>;
  /** Style for the outer animated wrapper (layout / width). */
  containerStyle?: StyleProp<ViewStyle>;
}

/** Pressable that physically "sinks" on touch using a UI-thread spring. */
export function PressableScale({
  children,
  activeScale = 0.965,
  style,
  containerStyle,
  onPressIn,
  onPressOut,
  disabled,
  ...rest
}: PressableScaleProps) {
  const pressed = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pressed.value, [0, 1], [1, activeScale]) }],
  }));

  return (
    <Animated.View style={[containerStyle, animatedStyle]}>
      <Pressable
        {...rest}
        disabled={disabled}
        onPressIn={(e) => {
          if (!disabled) pressed.value = withSpring(1, motion.spring.snappy);
          onPressIn?.(e);
        }}
        onPressOut={(e) => {
          pressed.value = withSpring(0, motion.spring.snappy);
          onPressOut?.(e);
        }}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/* -------------------------------------------------------------------------- */
/* Ambient / status motion                                                    */
/* -------------------------------------------------------------------------- */

/** Sweeps a decorative highlight across a surface that clips its children. */
export function ShimmerOverlay({ gradient, enabled = true, duration = 1450, pause = 0 }: {
  gradient: string;
  enabled?: boolean;
  duration?: number;
  pause?: number;
}) {
  const [width, setWidth] = useState(0);
  const progress = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const visible = enabled && !reduceMotion;
  const running = visible && width > 0;
  const bandWidth = width * 0.65;

  useEffect(() => {
    if (!running) return;
    progress.value = 0;
    const sweep = withTiming(1, { duration, easing: Easing.linear });
    progress.value = withRepeat(pause > 0
      ? withSequence(sweep, withDelay(pause, withTiming(0, { duration: 0 })))
      : sweep, -1);
    return () => cancelAnimation(progress);
  }, [duration, pause, progress, running]);

  const highlightStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (width + bandWidth) * progress.value - bandWidth }],
  }));

  if (!visible) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={StyleSheet.absoluteFill}
    >
      {running && (
        <Animated.View
          style={[
            { position: 'absolute', top: 0, bottom: 0, left: 0, width: bandWidth, experimental_backgroundImage: gradient },
            highlightStyle,
          ]}
        />
      )}
    </View>
  );
}

export interface PulseDotProps {
  color: string;
  size?: number;
  enabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Live indicator: a solid dot with an expanding, fading halo. */
export function PulseDot({ color, size = 8, enabled = true, style }: PulseDotProps) {
  const progress = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const animate = enabled && !reduceMotion;

  useEffect(() => {
    if (!animate) return;
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }),
      -1,
      false,
    );
    return () => cancelAnimation(progress);
  }, [animate, progress]);

  const haloStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0.55, 0]),
    transform: [{ scale: interpolate(progress.value, [0, 1], [1, 2.8]) }],
  }));

  return (
    <View pointerEvents="none" accessible={false} style={[{ width: size, height: size }, style]}>
      {animate && (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            { borderRadius: size / 2, backgroundColor: color },
            haloStyle,
          ]}
        />
      )}
      <View style={[StyleSheet.absoluteFill, { borderRadius: size / 2, backgroundColor: color }]} />
    </View>
  );
}

/** Pops a value (counter, badge, position) with a spring whenever `trigger` changes. */
export function useBounceOnChange(trigger: unknown) {
  const scale = useSharedValue(1);

  useEffect(() => {
    scale.value = withSequence(
      withTiming(1.18, { duration: 120 }),
      withSpring(1, motion.spring.bouncy),
    );
  }, [trigger, scale]);

  return useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
}

export interface BounceOnChangeProps {
  trigger: unknown;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function BounceOnChange({ trigger, children, style }: BounceOnChangeProps) {
  const animatedStyle = useBounceOnChange(trigger);
  return <Animated.View style={[style, animatedStyle]}>{children}</Animated.View>;
}

/** Gentle infinite float (used on hero badges / empty-state art). */
export function useFloat(amplitude = 4, duration = 2400) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(
      withTiming(1, { duration, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(t);
  }, [t, duration]);
  return useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(t.value, [0, 1], [0, -amplitude]) }],
  }));
}

/* -------------------------------------------------------------------------- */
/* Success state                                                              */
/* -------------------------------------------------------------------------- */

export interface SuccessCheckProps {
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

/** Elegant success mark: ring burst + circle spring + checkmark pop. */
export function SuccessCheck({ size = 88, color, style }: SuccessCheckProps) {
  const { colors } = useTheme();
  const tint = color ?? colors.success;
  const circle = useSharedValue(0);
  const check = useSharedValue(0);
  const ring = useSharedValue(0);

  useEffect(() => {
    circle.value = withSpring(1, motion.spring.bouncy);
    check.value = withDelay(180, withSpring(1, motion.spring.bouncy));
    ring.value = withDelay(120, withTiming(1, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [circle, check, ring]);

  const circleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: circle.value }],
  }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: check.value,
    transform: [
      { scale: interpolate(check.value, [0, 1], [0.4, 1]) },
      { rotate: `${interpolate(check.value, [0, 1], [-25, 0])}deg` },
    ],
  }));
  const ringStyle = useAnimatedStyle(() => ({
    opacity: interpolate(ring.value, [0, 1], [0.5, 0]),
    transform: [{ scale: interpolate(ring.value, [0, 1], [0.8, 1.7]) }],
  }));

  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: size / 2, borderWidth: 3, borderColor: tint },
          ringStyle,
        ]}
      />
      <Animated.View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: tint,
            alignItems: 'center',
            justifyContent: 'center',
          },
          circleStyle,
        ]}
      >
        <Animated.View style={checkStyle}>
          <Ionicons name="checkmark" size={size * 0.52} color={colors.onPrimary} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Scroll-driven motion                                                       */
/* -------------------------------------------------------------------------- */

/** Shared scroll position + UI-thread handler for `Animated.ScrollView`/`FlatList`. */
export function useScrollY() {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
    },
  });
  return { scrollY, onScroll };
}

/**
 * Parallax for hero photography: image drifts slower than content,
 * stretches on pull-down, and fades as it leaves the screen.
 */
export function useParallaxHeroStyle(scrollY: SharedValue<number>, height: number) {
  return useAnimatedStyle(() => {
    const y = scrollY.value;
    return {
      opacity: interpolate(y, [0, height * 0.9], [1, 0.25], Extrapolation.CLAMP),
      transform: [
        { translateY: interpolate(y, [-height, 0, height], [-height / 2, 0, height * 0.45], Extrapolation.CLAMP) },
        { scale: interpolate(y, [-height, 0], [1.6, 1], Extrapolation.CLAMP) },
      ],
    };
  });
}

/** Header that fades/slides in once the user scrolls past `threshold`. */
export function useStickyHeaderStyle(scrollY: SharedValue<number>, threshold: number) {
  return useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [threshold - 40, threshold], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(scrollY.value, [threshold - 40, threshold], [-8, 0], Extrapolation.CLAMP),
      },
    ],
  }));
}

export { Animated };

