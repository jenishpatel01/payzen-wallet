/**
 * PAYZEN mobile design tokens.
 *
 * Dark is the primary theme (Obsidian / Graphite surfaces, Emerald accents).
 * A light palette exists for users who choose it in Settings → Appearance.
 * Brand: Obsidian #101313 · Graphite #1B2220 · Emerald #00C987 · Soft White #F5F7F6 · Silver #A6B0AC
 */

export const brand = {
  obsidian: "#101313",
  graphite: "#1B2220",
  emerald: "#00C987",
  softWhite: "#F5F7F6",
  silver: "#A6B0AC",
} as const;

export interface Palette {
  bg: string;
  surface: string;
  surfaceRaised: string;
  surfaceHigh: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  textInverse: string;
  accent: string;
  accentPressed: string;
  accentSoft: string;
  onAccent: string;
  positive: string;
  negative: string;
  negativeSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  overlay: string;
  skeleton: string;
  tabBar: string;
}

export const dark: Palette = {
  bg: brand.obsidian,
  surface: "#151A19",
  surfaceRaised: brand.graphite,
  surfaceHigh: "#252E2B",
  border: "rgba(245,247,246,0.07)",
  borderStrong: "rgba(245,247,246,0.14)",
  text: brand.softWhite,
  textSecondary: brand.silver,
  textTertiary: "#6F7A76",
  textInverse: brand.obsidian,
  accent: brand.emerald,
  accentPressed: "#00B077",
  accentSoft: "rgba(0,201,135,0.13)",
  onAccent: brand.obsidian,
  positive: brand.emerald,
  negative: "#F2666F",
  negativeSoft: "rgba(242,102,111,0.13)",
  warning: "#F2B544",
  warningSoft: "rgba(242,181,68,0.13)",
  info: "#8CB8FF",
  overlay: "rgba(5,7,7,0.72)",
  skeleton: "rgba(245,247,246,0.06)",
  tabBar: "#101313",
};

export const light: Palette = {
  bg: brand.softWhite,
  surface: "#FFFFFF",
  surfaceRaised: "#FFFFFF",
  surfaceHigh: "#ECEFEE",
  border: "rgba(16,19,19,0.07)",
  borderStrong: "rgba(16,19,19,0.14)",
  text: brand.obsidian,
  textSecondary: "#58635F",
  textTertiary: "#8A9490",
  textInverse: brand.softWhite,
  accent: "#00A873",
  accentPressed: "#009366",
  accentSoft: "rgba(0,168,115,0.11)",
  onAccent: "#FFFFFF",
  positive: "#00A873",
  negative: "#D9414B",
  negativeSoft: "rgba(217,65,75,0.1)",
  warning: "#B97A06",
  warningSoft: "rgba(185,122,6,0.1)",
  info: "#2F6FD6",
  overlay: "rgba(16,19,19,0.45)",
  skeleton: "rgba(16,19,19,0.06)",
  tabBar: "#FFFFFF",
};

/** 4-pt spacing scale */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { xs: 6, sm: 10, md: 14, lg: 18, xl: 24, xxl: 32, pill: 999 } as const;

export const fonts = {
  regular: "Manrope_400Regular",
  medium: "Manrope_500Medium",
  semibold: "Manrope_600SemiBold",
  bold: "Manrope_700Bold",
  mono: "GeistMono_400Regular",
  monoMedium: "GeistMono_500Medium",
} as const;

/** Type scale: size / line height / weight. Deliberately restrained: no oversized headings. */
export const type = {
  balance: { fontSize: 36, lineHeight: 42, fontFamily: fonts.semibold, letterSpacing: -0.8 },
  title1: { fontSize: 24, lineHeight: 30, fontFamily: fonts.bold, letterSpacing: -0.4 },
  title2: { fontSize: 19, lineHeight: 25, fontFamily: fonts.semibold, letterSpacing: -0.2 },
  title3: { fontSize: 16, lineHeight: 22, fontFamily: fonts.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: fonts.medium },
  bodyRegular: { fontSize: 15, lineHeight: 21, fontFamily: fonts.regular },
  small: { fontSize: 13, lineHeight: 18, fontFamily: fonts.medium },
  caption: { fontSize: 12, lineHeight: 16, fontFamily: fonts.medium },
  micro: { fontSize: 11, lineHeight: 14, fontFamily: fonts.semibold, letterSpacing: 0.6 },
  mono: { fontSize: 14, lineHeight: 20, fontFamily: fonts.mono },
  monoSmall: { fontSize: 12, lineHeight: 16, fontFamily: fonts.mono },
} as const;
export type TypeVariant = keyof typeof type;

/** Elevation: dark UI relies on surface steps + hairlines; shadows are subtle. */
export const elevation = {
  none: {},
  low: { shadowColor: "#000", shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  high: { shadowColor: "#000", shadowOpacity: 0.32, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
} as const;

/** Minimum touch target (Apple HIG 44pt / Material 48dp). */
export const HIT = 44;

export const motion = { fast: 160, base: 240, slow: 380 } as const;
