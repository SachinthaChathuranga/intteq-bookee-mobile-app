import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './Button';
import { getShadow, radius, spacing } from './tokens';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: BottomSheetProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollView = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollOffset = useRef(0);
  const viewportHeight = useRef(0);

  const revealFocusedInput = useCallback(() => {
    const scroll = scrollView.current;
    const content = scroll?.getInnerViewRef();
    const input = TextInput.State.currentlyFocusedInput();
    if (!scroll || !content || !input || !viewportHeight.current) return;

    // Measure within the resized scroll area, so the footer stays above the keyboard too.
    input.measureLayout(content, (_x, y, _width, height) => {
      if (input !== TextInput.State.currentlyFocusedInput()) return;
      const bottom = scrollOffset.current + viewportHeight.current;
      if (y + height + spacing.sm > bottom) {
        scroll.scrollTo({ y: y + height + spacing.sm - viewportHeight.current, animated: true });
      }
    }, () => {});
  }, []);

  useEffect(() => {
    if (!visible) {
      scrollOffset.current = 0;
      viewportHeight.current = 0;
      return;
    }
    const listener = Keyboard.addListener('keyboardDidShow', revealFocusedInput);
    return () => listener.remove();
  }, [visible, revealFocusedInput]);

  const dismissBackdrop = () => {
    if (Keyboard.isVisible() || TextInput.State.currentlyFocusedInput()) {
      Keyboard.dismiss();
      return;
    }
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismissBackdrop}>
      {/* Android's native modal already resizes its window for the keyboard. */}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <Pressable style={styles.backdropDismiss} onPress={dismissBackdrop} accessible={false} />
        <View
          style={[
            styles.sheet,
            getShadow(colors, 'lg'),
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
              paddingBottom: Math.max(insets.bottom, spacing.lg),
            },
          ]}
        >
          <View style={styles.handleWrapper}>
            <View style={[styles.handle, { backgroundColor: colors.border }]} />
          </View>
          {title ? (
            <View style={styles.header}>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="heading2">{title}</AppText>
                {subtitle ? (
                  <AppText variant="caption" style={{ color: colors.textMuted }}>
                    {subtitle}
                  </AppText>
                ) : null}
              </View>
              <IconButton icon="close" size="sm" variant="subtle" onPress={() => {
                Keyboard.dismiss();
                onClose();
              }} />
            </View>
          ) : null}
          <ScrollView
            ref={scrollView}
            style={styles.scroll}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            scrollEventThrottle={16}
            onScroll={(event) => { scrollOffset.current = event.nativeEvent.contentOffset.y; }}
            onLayout={(event) => {
              const height = event.nativeEvent.layout.height;
              const shrank = height < viewportHeight.current;
              viewportHeight.current = height;
              if (shrank || Keyboard.isVisible()) revealFocusedInput();
            }}
          >
            {children}
          </ScrollView>
          {footer ? (
            <View style={[styles.footer, { borderTopColor: colors.divider }]}>{footer}</View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  sheet: {
    borderTopLeftRadius: radius.xxl + 4,
    borderTopRightRadius: radius.xxl + 4,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg + 2,
    maxHeight: '88%',
  },
  handleWrapper: {
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
  },
  body: {
    gap: spacing.md,
    paddingBottom: spacing.md,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  footer: {
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
