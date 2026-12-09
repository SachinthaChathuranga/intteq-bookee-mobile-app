import { palette } from './palette';

export interface ThemeColors {
  // Brand & Accents
  primary: string;
  onPrimary: string;
  primaryPressed: string;
  primaryLight: string;
  primaryBorder: string;
  secondary: string;
  secondaryLight: string;
  /** Brass — reserved for ratings & premium highlights. */
  accent: string;
  accentLight: string;

  // Surfaces & Backgrounds
  background: string;
  surface: string;
  elevatedSurface: string;
  card: string;
  /** Placeholder behind loading photos & skeletons. */
  surfaceMuted: string;
  inputBackground: string;
  tabBar: string;
  navigationBackground: string;

  /** Ink panels: dark hero surfaces used in both themes (KPI summary, queue ticket). */
  ink: string;
  inkRaised: string;
  onInk: string;
  onInkMuted: string;
  inkBorder: string;
  inkSubtle: string;
  inkAccent: string;

  /** Translucent chips/buttons placed on top of photography. */
  glass: string;
  glassStrong: string;
  onGlass: string;
  onGlassMuted: string;

  // Typography
  text: string;
  textSecondary: string;
  textMuted: string;
  placeholder: string;

  // Borders & Dividers
  border: string;
  divider: string;

  // Semantic Statuses
  success: string;
  successLight: string;
  successBorder: string;
  warning: string;
  warningLight: string;
  warningBorder: string;
  danger: string;
  dangerLight: string;
  dangerBorder: string;
  info: string;
  infoLight: string;
  infoBorder: string;
  purple: string;
  purpleLight: string;
  purpleBorder: string;
  favourite: string;

  // Utility
  disabled: string;
  overlay: string;
  star: string;
  transparent: string;
  shadowContact: string;
  shadowAmbient: string;
  highlightBorder: string;
}

/** CSS gradient strings for the native `experimental_backgroundImage` style prop. */
export interface ThemeGradients {
  /** Bottom-weighted scrim so text over photos stays readable. */
  photoScrim: string;
  /** Stronger, full-height scrim for compact photo tiles. */
  photoScrimStrong: string;
  /** Top scrim to keep the status bar legible over hero images. */
  photoScrimTop: string;
  /** Fades a hero photo into the screen background. */
  fadeToBackground: string;
  /** Ink + Deep Blue KPI hero panel (`from-slate-900 to-blue-950`). */
  ink: string;
  /** Subtle surface finish for raised cards. */
  card: string;
  /** Brand Blue panel (`from-blue-600 to-blue-700`). */
  brand: string;
  /** Favorites Rose-to-Pink banner (`from-rose-500 to-pink-600`). */
  favorites: string;
  /** Moving highlight band for skeleton shimmer. */
  shimmer: string;
  /** Blue sweep over an active service panel. */
  servingSheen: string;
  /** Shine over the owner take-home total. */
  takeHomeSheen: string;
}

export const lightColors: ThemeColors = {
  primary: palette.blue600,
  onPrimary: palette.white,
  primaryPressed: palette.blue700,
  primaryLight: palette.blue50,
  primaryBorder: palette.blue200,
  secondary: palette.blue800,
  secondaryLight: palette.blue100,
  accent: palette.brass500,
  accentLight: palette.brass50,

  background: palette.porcelain75,
  surface: palette.porcelain0,
  elevatedSurface: palette.porcelain0,
  card: palette.porcelain0,
  surfaceMuted: palette.porcelain100,
  inputBackground: palette.porcelain0,
  tabBar: palette.porcelain0,
  navigationBackground: palette.porcelain0,

  ink: palette.ink900,
  inkRaised: palette.ink800,
  onInk: palette.white,
  onInkMuted: palette.blue200,
  inkBorder: palette.whiteAlpha08,
  inkSubtle: palette.whiteAlpha05,
  inkAccent: palette.emerald300,

  glass: palette.whiteAlpha22,
  glassStrong: palette.whiteAlpha86,
  onGlass: palette.white,
  onGlassMuted: palette.whiteAlpha72,

  text: palette.ink900,
  textSecondary: palette.ink600,
  textMuted: palette.ink500,
  placeholder: palette.ink500,

  border: palette.porcelain200,
  divider: palette.porcelain100,

  success: palette.emerald600,
  successLight: palette.emerald50,
  successBorder: palette.emerald200,
  warning: palette.amber700,
  warningLight: palette.amber50,
  warningBorder: palette.amber200,
  danger: palette.rose600,
  dangerLight: palette.rose50,
  dangerBorder: palette.rose200,
  info: palette.sky700,
  infoLight: palette.sky50,
  infoBorder: palette.sky200,
  purple: palette.purple700,
  purpleLight: palette.purple50,
  purpleBorder: palette.purple200,
  favourite: palette.rose500,

  disabled: palette.porcelain200,
  overlay: palette.inkAlpha45,
  star: palette.brass400,
  transparent: palette.transparent,
  shadowContact: palette.slateAlpha05,
  shadowAmbient: palette.slateAlpha12,
  highlightBorder: palette.whiteAlpha22,
};

export const darkColors: ThemeColors = {
  primary: palette.blue400,
  onPrimary: palette.ink950,
  primaryPressed: palette.blue500,
  primaryLight: palette.azureAlpha16,
  primaryBorder: palette.azureAlpha30,
  secondary: palette.blue300,
  secondaryLight: palette.azureAlpha16,
  accent: palette.brass400,
  accentLight: palette.brassAlpha16,

  background: palette.ink950,
  surface: palette.ink900,
  elevatedSurface: palette.ink800,
  card: palette.ink850,
  surfaceMuted: palette.ink800,
  inputBackground: palette.ink850,
  tabBar: palette.ink900,
  navigationBackground: palette.ink900,

  ink: palette.ink800,
  inkRaised: palette.ink750,
  onInk: palette.white,
  onInkMuted: palette.blue200,
  inkBorder: palette.whiteAlpha08,
  inkSubtle: palette.whiteAlpha05,
  inkAccent: palette.emerald300,

  glass: palette.whiteAlpha14,
  glassStrong: palette.whiteAlpha86,
  onGlass: palette.white,
  onGlassMuted: palette.whiteAlpha72,

  text: palette.ink100,
  textSecondary: palette.ink300,
  textMuted: palette.ink400,
  placeholder: palette.ink400,

  border: palette.ink800,
  divider: palette.ink850,

  success: palette.emerald400,
  successLight: palette.emeraldAlpha16,
  successBorder: palette.emeraldAlpha30,
  warning: palette.amber400,
  warningLight: palette.amberAlpha16,
  warningBorder: palette.amberAlpha30,
  danger: palette.rose400,
  dangerLight: palette.roseAlpha16,
  dangerBorder: palette.roseAlpha30,
  info: palette.sky400,
  infoLight: palette.skyAlpha16,
  infoBorder: palette.skyAlpha30,
  purple: palette.purple400,
  purpleLight: palette.purpleAlpha16,
  purpleBorder: palette.purpleAlpha30,
  favourite: palette.rose400,

  disabled: palette.ink700,
  overlay: palette.inkAlpha72,
  star: palette.brass300,
  transparent: palette.transparent,
  shadowContact: palette.blackAlpha20,
  shadowAmbient: palette.blackAlpha32,
  highlightBorder: palette.whiteAlpha22,
};

const scrims = {
  photoScrim: `linear-gradient(180deg, ${palette.inkAlpha0} 25%, ${palette.inkAlpha88} 100%)`,
  photoScrimStrong: `linear-gradient(180deg, ${palette.inkAlpha20} 0%, ${palette.inkAlpha88} 100%)`,
  photoScrimTop: `linear-gradient(180deg, ${palette.inkAlpha60} 0%, ${palette.inkAlpha0} 100%)`,
};

export const lightGradients: ThemeGradients = {
  ...scrims,
  fadeToBackground: `linear-gradient(180deg, ${palette.porcelainAlpha0} 0%, ${palette.porcelain75} 100%)`,
  ink: `linear-gradient(155deg, ${palette.blue900} 0%, ${palette.blue950} 40%, ${palette.ink900} 100%)`,
  card: `linear-gradient(175deg, ${palette.porcelain0} 44%, ${palette.porcelain50} 100%)`,
  brand: `linear-gradient(175deg, ${palette.blue600} 15%, ${palette.blue700} 100%)`,
  favorites: `linear-gradient(90deg, ${palette.blue600} 0%, ${palette.blue700} 100%)`,
  shimmer: `linear-gradient(90deg, ${palette.transparent} 0%, ${palette.whiteAlpha42} 50%, ${palette.transparent} 100%)`,
  servingSheen: `linear-gradient(90deg, ${palette.transparent} 0%, ${palette.azureAlpha10} 50%, ${palette.transparent} 100%)`,
  takeHomeSheen: `linear-gradient(115deg, ${palette.transparent} 12%, ${palette.azureAlpha16} 40%, ${palette.whiteAlpha86} 55%, ${palette.transparent} 86%)`,
};

export const darkGradients: ThemeGradients = {
  ...scrims,
  fadeToBackground: `linear-gradient(180deg, ${palette.inkAlpha0} 0%, ${palette.ink950} 100%)`,
  ink: `linear-gradient(155deg, ${palette.blue900} 0%, ${palette.blue950} 40%, ${palette.ink900} 100%)`,
  card: `linear-gradient(175deg, ${palette.ink850} 44%, ${palette.ink900} 100%)`,
  brand: `linear-gradient(175deg, ${palette.blue400} 15%, ${palette.blue500} 100%)`,
  favorites: `linear-gradient(90deg, ${palette.blue600} 0%, ${palette.blue800} 100%)`,
  shimmer: `linear-gradient(90deg, ${palette.transparent} 0%, ${palette.whiteAlpha14} 50%, ${palette.transparent} 100%)`,
  servingSheen: `linear-gradient(90deg, ${palette.transparent} 0%, ${palette.azureAlpha16} 50%, ${palette.transparent} 100%)`,
  takeHomeSheen: `linear-gradient(115deg, ${palette.transparent} 12%, ${palette.azureAlpha30} 40%, ${palette.whiteAlpha22} 55%, ${palette.transparent} 86%)`,
};
