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
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { useT } from '../i18n';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './Button';
import { ModalToastViewport } from './Toast';
import { getShadow, radius, spacing } from './tokens';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Set true when already inside an open React Native <Modal> to layer inline and avoid iOS modal conflicts. */
  inModal?: boolean;
}

export function BottomSheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  inModal = false,
}: BottomSheetProps) {
  const t = useT();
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

  const sheetBody = (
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
        <View style={[styles.handleWrapper, !title && styles.untitledHeader]}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
        </View>
        <IconButton icon="close" size="md" variant="subtle" style={styles.close}
          accessibilityLabel={t('common.close')} onPress={() => {
            Keyboard.dismiss();
            onClose();
          }} />
        {title ? (
          <View style={styles.header}>
            <AppText variant="heading2">{title}</AppText>
            {subtitle ? (
              <AppText variant="caption" style={{ color: colors.textMuted }}>{subtitle}</AppText>
            ) : null}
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
  );

  if (inModal) {
    if (!visible) return null;
    return <View style={styles.inlineOverlay}>{sheetBody}</View>;
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={dismissBackdrop}>
      <SafeAreaProvider>
        {/* Android's native modal already resizes its window for the keyboard. */}
        {sheetBody}
        <ModalToastViewport visible={visible} />
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  inlineOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 40,
    elevation: 40,
  },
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
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  untitledHeader: {
    minHeight: 56,
  },
  close: {
    position: 'absolute',
    right: spacing.md,
    top: spacing.md,
    zIndex: 1,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
  },
  header: {
    gap: 2,
    paddingRight: 48,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
    minHeight: 48,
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
