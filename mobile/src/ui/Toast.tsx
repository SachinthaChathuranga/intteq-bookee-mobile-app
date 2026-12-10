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
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { useT } from '../i18n';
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
const hiddenOffset = -spacing.md;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastOptions | null>(null);
  const [layers, setLayers] = useState<string[]>([]);
  const translateY = useRef(new Animated.Value(hiddenOffset)).current;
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
      Animated.timing(translateY, { toValue: hiddenOffset, duration: 150, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 150, useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) setToast(null); });
  }, [opacity, translateY]);

  const showToast = useCallback((options: ToastOptions) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    translateY.stopAnimation();
    opacity.stopAnimation();
    setToast(options);
    if (options.tone === 'success') successNotification();
    else lightImpact();
    translateY.setValue(hiddenOffset);
    opacity.setValue(0);
    Animated.parallel([
      Animated.timing(translateY, { toValue: 0, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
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
  return visible && display?.layerId === id ? (
    <SafeAreaProvider pointerEvents="box-none" style={styles.modalViewport}>
      <ToastCard />
    </SafeAreaProvider>
  ) : null;
}

function ToastCard() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const display = useContext(ToastDisplayContext);
  if (!display?.toast) return null;
  const { toast, translateY, opacity, hideToast } = display;
  const appearance = {
    success: { icon: 'checkmark-circle-outline', foreground: colors.success, background: colors.successLight },
    error: { icon: 'alert-circle-outline', foreground: colors.danger, background: colors.dangerLight },
    warning: { icon: 'warning-outline', foreground: colors.warning, background: colors.warningLight },
    info: { icon: 'information-circle-outline', foreground: colors.info, background: colors.infoLight },
  } as const;
  const { icon, foreground, background } = appearance[toast.tone ?? 'info'];

  return (
    <Animated.View pointerEvents="box-none" style={[
      styles.wrapper,
      {
        top: insets.top + spacing.sm,
        left: insets.left + spacing.lg,
        right: insets.right + spacing.lg,
        opacity,
        transform: [{ translateY }],
      },
    ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        accessibilityHint={t('common.close')}
        onPress={hideToast}
        style={({ pressed }) => [
          styles.toastCard,
          getShadow(colors, 'md'),
          { backgroundColor: pressed ? colors.surfaceMuted : colors.elevatedSurface, borderColor: colors.border },
        ]}>
        <View style={[styles.iconBadge, { backgroundColor: background }]}>
          <Ionicons name={icon} size={20} color={foreground} accessible={false} />
        </View>
        <View style={styles.textCol}>
          <AppText variant="bodyBold">{toast.title}</AppText>
          {!!toast.message && <AppText variant="bodySmall" tone="secondary">{toast.message}</AppText>}
        </View>
        <View style={styles.closeIcon}>
          <Ionicons name="close" size={18} color={colors.textSecondary} accessible={false} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  modalViewport: {
    ...StyleSheet.absoluteFill,
    zIndex: 9999,
  },
  wrapper: {
    position: 'absolute',
    alignItems: 'center',
    zIndex: 9999,
  },
  toastCard: {
    width: '100%',
    maxWidth: 420,
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  iconBadge: {
    width: spacing.xxl,
    height: spacing.xxl,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  closeIcon: {
    width: spacing.xl,
    height: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

