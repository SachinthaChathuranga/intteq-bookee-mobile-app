import { Image, type ImageContentFit, type ImageSource } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ImageRequireSource, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

export const SALON_COVERS: readonly ImageRequireSource[] = [
  require('../../assets/photos/cover-noir.jpg'),
  require('../../assets/photos/cover-brick.jpg'),
  require('../../assets/photos/cover-ivory.jpg'),
  require('../../assets/photos/cover-marble.jpg'),
  require('../../assets/photos/cover-rose.jpg'),
  require('../../assets/photos/cover-mono.jpg'),
] as const;

export const HERO_PROMO_IMAGE: ImageRequireSource = require('../../assets/photos/promo-queue.jpg');
export const AUTH_HERO_IMAGE: ImageRequireSource = require('../../assets/photos/auth-chair.jpg');
export const EMPTY_TOOLS_IMAGE: ImageRequireSource = require('../../assets/photos/empty-tools.jpg');

export const CATEGORY_IMAGES = {
  all: require('../../assets/photos/cover-noir.jpg') as ImageRequireSource,
  haircut: require('../../assets/photos/category-haircut.jpg') as ImageRequireSource,
  beard: require('../../assets/photos/category-beard.jpg') as ImageRequireSource,
  kids: require('../../assets/photos/category-kids.jpg') as ImageRequireSource,
} as const;

export const WORKSPACE_COVERS = {
  barber: require('../../assets/photos/workspace-barber.jpg') as ImageRequireSource,
  reception: require('../../assets/photos/workspace-reception.jpg') as ImageRequireSource,
  owner: require('../../assets/photos/workspace-owner.jpg') as ImageRequireSource,
} as const;

function hashSeed(seed?: string | null): number {
  if (!seed) return 0;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

/**
 * Picks a deterministic bundled salon cover image for any salon/branch ID or name,
 * so different salons never all display the same photo when no remote cover URL is set.
 */
export function getFallbackSalonCover(seed?: string | null): ImageRequireSource {
  const index = hashSeed(seed) % SALON_COVERS.length;
  return SALON_COVERS[index]!;
}

export function resolveSalonCoverSource(options: {
  coverImageUrl?: string | null;
  businessLogo?: string | null;
  seed?: string | null;
}): { primary: ImageSource | ImageRequireSource; fallback: ImageRequireSource } {
  const fallback = getFallbackSalonCover(options.seed);
  const remoteUrl = options.coverImageUrl?.trim() || options.businessLogo?.trim();
  if (remoteUrl) {
    return { primary: { uri: remoteUrl }, fallback };
  }
  return { primary: fallback, fallback };
}

export interface AppImageProps {
  source?: ImageSource | ImageRequireSource | string | null;
  fallbackSeed?: string | null;
  fallbackSource?: ImageRequireSource;
  contentFit?: ImageContentFit;
  scrim?: 'none' | 'bottom' | 'strong' | 'top' | 'fadeToBg';
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

/**
 * High-performance image container powered by `expo-image` with:
 * - memory + disk caching
 * - smooth 240ms cross-dissolve entrance animation
 * - automatic fallback to curated bundled photography on missing or broken URLs
 * - optional editorial scrim overlay for text legibility
 */
export function AppImage({
  source,
  fallbackSeed,
  fallbackSource,
  contentFit = 'cover',
  scrim = 'none',
  borderRadius = 0,
  style,
  children,
}: AppImageProps) {
  const { colors, gradients } = useTheme();
  const [failed, setFailed] = useState(false);
  const sourceKey = typeof source === 'string' ? source : typeof source === 'number' ? source : source?.uri;
  useEffect(() => {
    setFailed(false);
  }, [sourceKey]);

  const fallback = fallbackSource ?? getFallbackSalonCover(fallbackSeed);
  let resolvedSource: ImageSource | ImageRequireSource = fallback;

  if (!failed && source) {
    if (typeof source === 'string') {
      resolvedSource = source.trim() ? { uri: source.trim() } : fallback;
    } else {
      resolvedSource = source;
    }
  }

  const scrimGradient =
    scrim === 'bottom'
      ? gradients.photoScrim
      : scrim === 'strong'
        ? gradients.photoScrimStrong
        : scrim === 'top'
          ? gradients.photoScrimTop
          : scrim === 'fadeToBg'
            ? gradients.fadeToBackground
            : undefined;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.surfaceMuted, borderRadius },
        style,
      ]}
    >
      <Image
        source={resolvedSource}
        placeholder={fallback}
        placeholderContentFit="cover"
        contentFit={contentFit}
        transition={240}
        cachePolicy="memory-disk"
        onError={() => setFailed(true)}
        style={[StyleSheet.absoluteFill, { borderRadius }]}
      />
      {scrimGradient ? (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              borderRadius,
              experimental_backgroundImage: scrimGradient,
            },
          ]}
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
});

