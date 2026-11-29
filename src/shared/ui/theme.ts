import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SystemUI from 'expo-system-ui';
import { useColorScheme, type TextStyle } from 'react-native';
import { Easing, ReduceMotion } from 'react-native-reanimated';
import { preferences } from '../lib/storage/preferences';

/**
 * "Rukh" design tokens. Primary brand #001c4f (navy); the Night brand and in-progress colours are
 * derived from it with the Rukh formula (same hue, lightest shade that keeps white text at 4.5:1).
 * Colours come in two themes. Spacing, radius, type, size and motion are theme-independent.
 * Screens read colours only through useTheme(), so a theme switch repaints at once. The circular reveal
 * from the header's theme button is an overlay on top of that instant repaint (ThemeTransition), not a
 * colour tween.
 */

export type Scheme = 'day' | 'night';
export type ThemePreference = 'auto' | Scheme;

export interface Colors {
  brand: string;
  onBrand: string;
  headerBg: string;
  onHeader: string;
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  inkMuted: string;
  line: string;
  accentSky: string;
  /** Dispatcher changes ONLY (and the call button after a breakdown report). */
  warn: string;
  onWarn: string;
  flash: string;
  danger: string;
  success: string;
  scrim: string;
  /** One colour per job status. Keys mirror the assignment entity's `AssignmentStatus`. */
  status: { not_started: string; on_the_way: string; arrived_at_pickup: string; in_progress: string; completed: string };
  /** Soft grounds: a confirmed thing (success), a report dispatch knows about (warn), a breakdown (danger). */
  successSoft: string;
  warnSoft: string;
  /** Text on warnSoft, if any. */
  warnInk: string;
  dangerSoft: string;
  /** Soft ground for neutral information (info banners, the sky-toned state art). */
  skySoft: string;
  /** A filled danger area that carries white text in both themes (the reported-breakdown track). */
  dangerFill: string;
  /** The current job's filled card. */
  heroBg: string;
  heroInk: string;
  heroMuted: string;
  /** Route border around the hero card. */
  routeBase: string;
  routeAhead: string;
  routeOnTime: string;
  routeLate: string;
  routeDone: string;
  routePickup: string;
  hazard: string;
  /** The little top-down bus on the route border (drawn on the navy hero in both themes). */
  bus: { body: string; roof: string; glass: string };
}

/** Same in both themes: these all sit on the navy hero card. */
const heroShared = {
  heroInk: '#ffffff',
  heroMuted: 'rgba(255,255,255,0.72)',
  routeBase: 'rgba(255,255,255,0.16)',
  routeAhead: 'rgba(255,255,255,0.38)',
  routeOnTime: '#5ab8ff',
  routeLate: '#ff6b6b',
  routeDone: '#3dd68c',
  routePickup: '#b4a8ff',
  hazard: '#ffc83d',
  bus: { body: '#ffffff', roof: '#cfd6ea', glass: '#5ab8ff' },
};

const day: Colors = {
  brand: '#001c4f',
  onBrand: '#ffffff',
  headerBg: '#001c4f',
  onHeader: '#ffffff',
  bg: '#eef0f6',
  surface: '#ffffff',
  surface2: '#edeff5',
  ink: '#23252f',
  inkMuted: '#5f6371',
  line: '#d7dae4',
  accentSky: '#1677c9',
  warn: '#ffc83d',
  onWarn: '#23252f',
  flash: '#ffe7a3',
  danger: '#c93434',
  success: '#1a8f50',
  scrim: 'rgba(14,22,56,0.45)',
  successSoft: '#e3f5ea',
  warnSoft: '#fff3cc',
  warnInk: '#8a5a00',
  dangerSoft: '#fbe6e6',
  skySoft: '#e3efff',
  dangerFill: '#c93434',
  heroBg: '#0f1f5c',
  ...heroShared,
  status: {
    not_started: '#8a8fa0',
    on_the_way: '#1677c9',
    arrived_at_pickup: '#6c5ce7',
    in_progress: '#001c4f',
    completed: '#1a8f50',
  },
};

const night: Colors = {
  brand: '#1c6cff',
  onBrand: '#ffffff',
  headerBg: '#000000',
  onHeader: '#f2f3f7',
  bg: '#000000',
  surface: '#121317',
  surface2: '#1c1e24',
  ink: '#f2f3f7',
  inkMuted: '#9ba0ae',
  line: '#2a2d35',
  accentSky: '#5ab8ff',
  warn: '#ffc83d',
  onWarn: '#23252f',
  flash: '#4a3b05',
  danger: '#ff6b6b',
  success: '#3dd68c',
  scrim: 'rgba(0,0,0,0.65)',
  successSoft: '#10291c',
  warnSoft: '#2b2306',
  warnInk: '#ffd27a',
  dangerSoft: '#2e1416',
  skySoft: '#0e2238',
  dangerFill: '#c93434',
  heroBg: '#14204f',
  ...heroShared,
  status: {
    not_started: '#6e7383',
    on_the_way: '#5ab8ff',
    arrived_at_pickup: '#a79bff',
    in_progress: '#3d82ff',
    completed: '#3dd68c',
  },
};

export const palettes: Record<Scheme, Colors> = { day, night };

export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 } as const;
export const radius = { sm: 10, md: 16, lg: 24, xl: 32, pill: 999 } as const;
/** Drivers tap with gloves, in a moving vehicle: generous minimums. */
export const size = { tapMin: 56, tapPrimary: 72, hold: 104 } as const;

/** How far the content panel overlaps the coloured header. */
export const PANEL_OVERLAP = 30;

/** One file per weight: fontWeight on a custom family falls back to the system font on Android. */
export const fonts = {
  400: 'Onest_400Regular',
  500: 'Onest_500Medium',
  600: 'Onest_600SemiBold',
  700: 'Onest_700Bold',
  800: 'Onest_800ExtraBold',
} as const;

const tabular: TextStyle['fontVariant'] = ['tabular-nums'];

export const type = {
  display: { fontFamily: fonts[800], fontSize: 34, lineHeight: 38, letterSpacing: -0.5, fontVariant: tabular },
  timeXl: { fontFamily: fonts[800], fontSize: 44, lineHeight: 46, letterSpacing: -0.8, fontVariant: tabular },
  time: { fontFamily: fonts[700], fontSize: 28, lineHeight: 32, letterSpacing: -0.3, fontVariant: tabular },
  title: { fontFamily: fonts[700], fontSize: 22, lineHeight: 28, fontVariant: tabular },
  bodyLg: { fontFamily: fonts[600], fontSize: 18, lineHeight: 24, fontVariant: tabular },
  body: { fontFamily: fonts[400], fontSize: 16, lineHeight: 22, fontVariant: tabular },
  label: { fontFamily: fonts[700], fontSize: 13, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  caption: { fontFamily: fonts[500], fontSize: 13, lineHeight: 18, fontVariant: tabular },
} satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof type;

/** Durations in ms. Every timing in a component comes from here. */
export const motion = {
  tap: 120,
  base: 240,
  sheet: 420,
  sheetOut: 260,
  hold: 1200,
  /** Draining an unfinished hold runs at 3× speed. */
  holdDrain: 400,
  burst: 600,
  flash: 1600,
  pulse: 1800,
  /** The header's "Live" connection dot: a slower, softer ring. */
  livePulse: 2000,
  snapBack: 320,
  chevron: 1600,
  confirmedLabel: 700,
  stagger: 70,
  diffStagger: 140,
  strikeDelay: 260,
  strike: 320,
  arrowDelay: 520,
  newValueDelay: 600,
  newValue: 360,
  toast: 2600,
  undoWindow: 5000,
  backOnline: 1600,
  buzzGap: 400,
  /** Hazard lights: on for half of this, off for the other half. */
  hazardBlink: 800,
  /** A just-completed card stays this long on the list before folding into the "Completed" row. */
  completedLinger: 2600,
} as const;

/** Route border: the bus's displayed position eases toward its target at this rate (per second). */
export const routeMotion = { ease: 3, colorChange: 240, burst: 600, pulseScale: 2.8, burstScale: 3 } as const;

/** Job screen: check-in, reports and their popup. */
export const tripMotion = {
  /** The Check in button stays green this long before the next stop slides in. */
  checkedHold: 1100,
  stopSlide: 420,
  stopSlideOffset: 40,
  routeFill: 600,
  drawCheck: 350,
  undoWindow: 5000,
  rowFlash: 1000,
  sendIcon: 700,
  shake: 400,
  badgePop: 350,
  popupVisible: 5200,
  cancelledNotice: 1600,
  breakdownBuzzGap: 380,
} as const;

/** Login and the simulated Face ID prompt. */
export const authMotion = {
  /** Invalid field / unrecognised face: ±10 px. */
  shake: 420,
  backdrop: 200,
  /** The scanning phase before the (simulated) result. */
  scan: 1200,
  /** Corner "breathing" loop. */
  breathe: 900,
  checkDraw: 400,
  /** The ✓ stays this long before the prompt closes. */
  successHold: 650,
  /** Welcome back opens the prompt by itself this long after mount. */
  autoPrompt: 600,
  /** "✓ Signed in" stays on the button this long before the screen changes. */
  signedInHold: 600,
  /** "Use password": the cursor moves into the password field after the screen settles. */
  focusPassword: 400,
  /** The form card grows or shrinks when the inline error line comes and goes. */
  cardResize: 200,
  errorIn: 160,
  errorOut: 120,
} as const;

/** The header's theme button and the circular reveal (ThemeTransition). */
export const themeMotion = {
  /** The circle, from the button to the farthest corner. */
  reveal: 650,
  /** Sun ↔ moon morph. */
  icon: 500,
  /** Reduce Motion: the old theme crossfades away instead. */
  reducedFade: 200,
  longPress: 500,
  /** Give up on the reveal (and switch at once) if the snapshot of the old theme is slower than this. */
  snapshotBudget: 150,
} as const;

/** Hero card handover: how long a just-completed hero stays, then how long it takes to fold away. */
export const handover = { collapse: 600, foldOpen: 450 } as const;

export const easing = {
  out: Easing.bezier(0.22, 1, 0.36, 1),
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  in: Easing.bezier(0.55, 0, 1, 0.45),
};

/** Slight overshoot. Under reduced motion, components switch to a timing instead. */
export const sheetSpring = { damping: 18, stiffness: 180, mass: 1 } as const;

/** The simulated Face ID HUD popping in: quicker and springier than a sheet. */
export const hudSpring = { damping: 14, stiffness: 260 } as const;

/**
 * Animations that do a job (hold progress, snap back, sheets) must run even with the system's
 * Reduce Motion on: Reanimated's default would make them finish instantly, so a hold would fire on
 * touch-down. Decorative loops check useReducedMotion() themselves and don't start at all.
 */
export const functional = { reduceMotion: ReduceMotion.Never } as const;

/** Card elevation: a soft shadow by day, a hairline border at night (no shadows on true black). */
export function cardChrome(c: Colors, scheme: Scheme) {
  return scheme === 'day'
    ? { boxShadow: '0px 1px 2px rgba(20,30,80,0.06)', borderWidth: 0 }
    : { borderWidth: 1, borderColor: c.line };
}

export function sheetChrome(scheme: Scheme) {
  return scheme === 'day' ? { boxShadow: '0px -10px 32px rgba(14,22,56,0.18)' } : {};
}

// ---------------------------------------------------------------- provider

interface ThemeValue {
  colors: Colors;
  scheme: Scheme;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  /** False until the saved preference is read, so the splash screen can wait for it. */
  ready: boolean;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference>('auto');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    preferences.loadTheme().then((p) => {
      if (p) setPref(p);
      setReady(true);
    });
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPref(p);
    preferences.saveTheme(p).catch(() => {});
  }, []);

  const scheme: Scheme = preference === 'auto' ? (system === 'dark' ? 'night' : 'day') : preference;
  // Root view colour behind everything (keyboard gaps, rotation, the area around a scaled screen).
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(palettes[scheme].headerBg).catch(() => {});
  }, [scheme]);
  const value = useMemo(
    () => ({ colors: palettes[scheme], scheme, preference, setPreference, ready }),
    [scheme, preference, setPreference, ready],
  );
  return createElement(ThemeContext.Provider, { value }, children);
}

/** For the crash screen, which may render outside ThemeProvider: falls back to the system scheme. */
export function useThemeOptional(): { colors: Colors; scheme: Scheme } {
  const ctx = useContext(ThemeContext);
  const system = useColorScheme();
  if (ctx) return ctx;
  const scheme: Scheme = system === 'dark' ? 'night' : 'day';
  return { colors: palettes[scheme], scheme };
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
