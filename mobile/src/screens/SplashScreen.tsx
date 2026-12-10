import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { appConfig } from '../config/app';
import { useT } from '../i18n';
import { useTheme } from '../theme/ThemeProvider';
import { AppImage, AUTH_HERO_IMAGE } from '../ui/photos';
import { radius, spacing } from '../ui/tokens';

export function AuthBrandMark({ large = false }: { large?: boolean }) {
  const { colors, gradients } = useTheme();
  return (
    <View style={[
      styles.mark, large && styles.largeMark,
      { backgroundColor: colors.primary, experimental_backgroundImage: gradients.brand },
    ]}>
      <Ionicons name="cut-outline" size={large ? 32 : 20} color={colors.onPrimary} accessible={false} />
    </View>
  );
}

export function SplashScreen() {
  const t = useT();
  const { colors, gradients } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { backgroundColor: colors.ink }]}>
      <StatusBar style="light" />
      <AppImage source={AUTH_HERO_IMAGE} scrim="strong" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { experimental_backgroundImage: gradients.photoScrim }]} />
      <View style={[styles.content, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl }]}>
        <View style={styles.brand}>
          <AuthBrandMark large />
          <AppText variant="display" style={[styles.name, { color: colors.onInk }]}>{appConfig.name}</AppText>
          <AppText variant="bodySmall" style={[styles.center, { color: colors.onInkMuted }]}>{t('ui.auth.brandDescription')}</AppText>
        </View>
        <View accessibilityRole="progressbar" accessibilityLabel={t('app.loading')}
          style={[styles.loader, { backgroundColor: colors.glassStrong, borderColor: colors.highlightBorder }]}>
          <ActivityIndicator size="small" color={colors.onInk} />
          <AppText variant="caption" style={{ color: colors.onInk }}>{t('app.loading')}</AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: spacing.xl, gap: spacing.xxl },
  brand: { alignItems: 'center', gap: spacing.sm, width: '100%', maxWidth: 480, paddingVertical: spacing.xl },
  name: { fontSize: 40, lineHeight: 48, textAlign: 'center' },
  center: { textAlign: 'center' },
  mark: { width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  largeMark: { width: 64, height: 64, borderRadius: radius.xl, marginBottom: spacing.sm },
  loader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.full },
});
