/**
 * Arquivo gerado por scripts/design-tokens.mjs a partir de docs/design/tokens.json.
 * Nao edite a mao: rode `make tokens` para regerar.
 */

export type DesignThemeName = 'light' | 'dark' | 'amoled';

export type DesignColors = {
  surface: string;
  surfaceAlt: string;
  surfaceRaised: string;
  line: string;
  text: string;
  textMuted: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  danger: string;
  success: string;
  warning: string;
  dev: string;
  info: string;
  overlay: string;
};

export const designColors: Record<DesignThemeName, DesignColors> = {
  light: {
    surface: '#eceee9',
    surfaceAlt: '#e3e6e0',
    surfaceRaised: '#dadfd7',
    line: '#d2d6cf',
    text: '#232622',
    textMuted: '#5c625b',
    primary: '#3f5a4e',
    primarySoft: '#dce3e0',
    onPrimary: '#fbfaf7',
    danger: '#9c6259',
    success: '#5c7a63',
    warning: '#8b7444',
    dev: '#b3642e',
    info: '#5a6f80',
    overlay: 'rgba(0,0,0,0.18)',
  },
  dark: {
    surface: '#171a18',
    surfaceAlt: '#1f2320',
    surfaceRaised: '#272c28',
    line: '#2f3431',
    text: '#e4e8e3',
    textMuted: '#a1a8a2',
    primary: '#7fd3a8',
    primarySoft: '#14251d',
    onPrimary: '#07120c',
    danger: '#c78f85',
    success: '#94b09a',
    warning: '#c6ab77',
    dev: '#e0a273',
    info: '#9ab3c4',
    overlay: 'rgba(0,0,0,0.45)',
  },
  amoled: {
    surface: '#000000',
    surfaceAlt: '#0b0d0c',
    surfaceRaised: '#151817',
    line: '#242826',
    text: '#e4e8e3',
    textMuted: '#9aa198',
    primary: '#7fd3a8',
    primarySoft: '#14251d',
    onPrimary: '#07120c',
    danger: '#c78f85',
    success: '#94b09a',
    warning: '#c6ab77',
    dev: '#e0a273',
    info: '#9ab3c4',
    overlay: 'rgba(0,0,0,0.55)',
  },
};

export const designType = {
  greeting: {
    size: 48,
    weight: 600,
    lineHeight: 1.05,
    letterSpacing: -0.025,
  },
  clock: {
    size: 40,
    weight: 600,
    lineHeight: 1.05,
    letterSpacing: 0.01,
  },
  display: {
    size: 22,
    weight: 600,
    lineHeight: 1.2,
    letterSpacing: -0.01,
  },
  title: {
    size: 18,
    weight: 600,
    lineHeight: 1.3,
    letterSpacing: -0.005,
  },
  body: {
    size: 14,
    weight: 500,
    lineHeight: 1.4,
    letterSpacing: 0,
  },
  label: {
    size: 10.5,
    weight: 500,
    lineHeight: 1.2,
    letterSpacing: 0.1,
  },
  mono: {
    size: 12,
    weight: 500,
    lineHeight: 1.2,
    letterSpacing: 0.02,
  },
} as const;

export const designSpace = {
  s2: 2,
  s4: 4,
  s6: 6,
  s8: 8,
  s12: 12,
  s16: 16,
  s24: 24,
  s32: 32,
} as const;

export const designRadius = {
  control: 8,
  surface: 10,
} as const;

export const designFocus = {
  width: 1,
  offset: 2,
} as const;

export const designControl = {
  sm: 22,
  md: 28,
  lg: 32,
  padSm: 7,
  padMd: 9,
  padLg: 12,
} as const;

export const designMeter = {
  height: 2,
  gap: 8,
  compose: 44,
} as const;

export const designRow = {
  touch: 44,
  dense: 28,
  list: 44,
} as const;

export const designChip = {
  height: 20,
  small: 18,
  tiny: 10,
  tinyFont: 6.5,
  tinyDot: 2,
  radius: 999,
} as const;

export const designTree = {
  cell: 14,
  rail: 6,
  guide: 1,
} as const;

export const designMark = {
  size: 8,
  stroke: 1.5,
  tick: 4,
} as const;

export const designChart = {
  height: 84,
  top: 8,
  base: 64,
  labels: 78,
  barMin: 3,
  colMin: 5,
  colMax: 16,
  colRatio: 0.52,
  sessionMin: 10,
  sessionBarMin: 6,
} as const;

export const designIcon = {
  sm: 12,
  md: 14,
  lg: 24,
  box: 16,
  stroke: 1.5,
  strokeDetail: 1.3,
  set: ["menu","plus","back","forward","search","mic","panel","theme","more","tree","book","grid","sync","close","chevron","check","pin","tag","alert","cloud","cloud-off","server","sort","chart","image","link","doc","clock","bell","calendar","network","trash","play","pause","stop","gear"],
} as const;

export const designReading = {
  family: 'Newsreader',
  stack: "\"Newsreader\", Georgia, serif",
  size: 16,
  weight: 400,
  lineHeight: 1.5,
  measure: 44,
} as const;

export const designLayout = {
  page: 420,
  measure: 58,
  gutter: 28,
  sidebar: 304,
  rail: 34,
  toolbar: 36,
  appbar: 46,
  editbar: 40,
  aside: 340,
  tab: 28,
  spread: 520,
  phone: 324,
} as const;

export const designLayer = {
  content: 0,
  rail: 1,
  toolbar: 2,
  sheet: 40,
  dialog: 50,
  notice: 60,
  tooltip: 70,
} as const;

export const designMotion = {
  fast: 120,
  base: 200,
  drawer: 200,
  page: 280,
  pageEase: "cubic-bezier(0.22, 0.61, 0.36, 1)",
  ease: "cubic-bezier(0.2, 0, 0, 1)",
} as const;

export const designNotice = {
  dwell: 6000,
} as const;

export const designWave = {
  height: 44,
  bar: 1.5,
  gap: 1,
  min: 2,
  idle: 0.26,
  played: 1,
} as const;

export const designState = {
  bar: 2,
  disabled: 0.45,
} as const;

export const designFont = {
  regular: 'SchibstedGrotesk-Medium',
  semibold: 'SchibstedGrotesk-SemiBold',
  monoStack: "ui-monospace, \"SF Mono\", SFMono-Regular, Menlo, Consolas, \"Liberation Mono\", monospace",
} as const;
