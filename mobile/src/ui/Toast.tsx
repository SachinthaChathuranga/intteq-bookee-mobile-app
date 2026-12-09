import { Ionicons } from '@expo/vector-icons';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { useTheme } from '../theme/ThemeProvider';
import { lightImpact, successNotification } from './haptics';
import { getShadow, radius, spacing } from './tokens';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  title: string;
  message?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue>({ showToast: () => {} });

interface ToastDisplay {
  toast: ToastOptions | null;
  translateY: Animated.Value;
  opacity: Animated.Value;
  hideToast: () => void;
  layerId?: string;
  registerLayer: (id: string) => () => void;
}

const ToastDisplayContext = createContext<ToastDisplay | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const [layers, setLayers] = useState<string[]>([]);
  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const registerLayer = useCallback((id: string) => {
    setLayers((previous) => [...previous, id]);
    return () => setLayers((previous) => previous.filter((item) => item !== id));
  }, []);

  const hideToast = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(translateY, { toValue: -120, duration: 220, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) setToast(null); });
  }, [opacity, translateY]);

  const showToast = useCallback((options: ToastOptions) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    translateY.stopAnimation();
    opacity.stopAnimation();
    setToast(options);
    if (options.tone === 'success') successNotification();
    else lightImpact();
    translateY.setValue(-100);
    opacity.setValue(0);
    Animated.parallel([
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, speed: 22, bounciness: 6 }),
      Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
    ]).start();
    timerRef.current = setTimeout(hideToast, options.durationMs ?? 3200);
  }, [hideToast, opacity, translateY]);

  const layerId = layers[layers.length - 1];
  return (
    <ToastContext.Provider value={{ showToast }}>
      <ToastDisplayContext.Provider value={{ toast, translateY, opacity, hideToast, layerId, registerLayer }}>
        {children}
        {!layerId && <ToastCard />}
      </ToastDisplayContext.Provider>
    </ToastContext.Provider>
  );
}

export function ModalToastViewport({ visible }: { visible: boolean }) {
  const id = useId();
  const display = useContext(ToastDisplayContext);
  const registerLayer = display?.registerLayer;
  useLayoutEffect(() => {
    if (visible) return registerLayer?.(id);
  }, [id, visible, registerLayer]);
  return visible && display?.layerId === id ? <ToastCard /> : null;
}

function ToastCard() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const display = useContext(ToastDisplayContext);
  if (!display?.toast) return null;
  const { toast, translateY, opacity, hideToast } = display;
  const tone = toast?.tone ?? 'info';
  const iconMap: Record<ToastTone, keyof typeof Ionicons.glyphMap> = {
    success: 'checkmark-circle',
    error: 'alert-circle',
    warning: 'warning',
    info: 'information-circle',
  };

  const colorMap: Record<ToastTone, string> = {
    success: colors.success,
    error: colors.danger,
    warning: colors.warning,
    info: colors.primary,
  };

  const bgMap: Record<ToastTone, string> = {
    success: colors.successLight,
    error: colors.dangerLight,
    warning: colors.warningLight,
    info: colors.primaryLight,
  };

  const borderMap: Record<ToastTone, string> = {
    success: colors.successBorder,
    error: colors.dangerBorder,
    warning: colors.warningBorder,
    info: colors.primaryBorder,
  };

  return (
    <Animated.View pointerEvents="box-none" style={[
      styles.wrapper,
      { top: Math.max(insets.top + spacing.sm, spacing.lg), opacity, transform: [{ translateY }] },
    ]}>
      <Pressable accessibilityLiveRegion="polite" onPress={hideToast} style={[
        styles.toastCard,
        getShadow(colors, 'lg'),
        { backgroundColor: colors.elevatedSurface, borderColor: borderMap[tone] },
      ]}>
        <View style={[styles.accentBar, { backgroundColor: colorMap[tone] }]} />
        <View style={[styles.iconBadge, { backgroundColor: bgMap[tone] }]}>
          <Ionicons name={iconMap[tone]} size={20} color={colorMap[tone]} />
        </View>
        <View style={styles.textCol}>
          <AppText variant="bodyBold" numberOfLines={2}>{toast.title}</AppText>
          {!!toast.message && <AppText variant="caption" tone="secondary" numberOfLines={2}>{toast.message}</AppText>}
        </View>
        <Ionicons name="close" size={18} color={colors.textMuted} />
      </Pressable>
    </Animated.View>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 9999,
  },
  toastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingLeft: spacing.md + 4,
    paddingRight: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  accentBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    borderTopLeftRadius: radius.xl - 1,
    borderBottomLeftRadius: radius.xl - 1,
  },
  iconBadge: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
});

