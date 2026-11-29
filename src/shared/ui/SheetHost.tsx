import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  Extrapolation,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { easing, fonts, functional, motion, palettes, radius, sheetChrome, sheetSpring, space, useTheme } from './theme';
import { t } from '../i18n';

/**
 * Every popup in the app rises from the bottom: one host, mounted once at the root.
 * It is a plain absolutely positioned layer (not an RN Modal), so a sheet can pre-empt another one,
 * which iOS can't do with two native modals.
 *
 *  - One sheet at a time. A higher `priority` pre-empts the open sheet: that one is dismissed (its
 *    `onDismiss` runs) and is NOT reopened by itself. A lower priority waits in a queue.
 *  - `blocking` sheets ignore swipe-down, backdrop taps and Android back: only their own buttons close them.
 */

export interface SheetSpec {
  id: string;
  priority?: number;
  blocking?: boolean;
  /** Read at render time; use a component that pulls live data from context, not a snapshot. */
  render: () => ReactNode;
  /** Runs whenever the sheet goes away, for whatever reason (its buttons, swipe, pre-emption). */
  onDismiss?: () => void;
  accessibilityLabel?: string;
}

/** Lets custom toast content close itself or keep itself up a little longer (e.g. a "cancelled" note). */
export interface ToastControl {
  close: () => void;
  /** Restart the auto-hide timer with this many ms left. */
  holdFor: (ms: number) => void;
}

export interface ToastSpec {
  /** Plain toast text (ignored when `render` is given). */
  text?: string;
  action?: { label: string; onPress: () => void };
  /** Runs when the toast leaves without its action being pressed (timeout, replaced, app backgrounded). */
  onExpire?: () => void;
  /** A richer "popup" on a surface card (the report popup). Reads live data itself, like a sheet. */
  render?: (control: ToastControl) => ReactNode;
  /** Auto-hide after this long (defaults: 2.6 s, or 5 s with an action). */
  durationMs?: number;
}

interface OverlayApi {
  open: (spec: SheetSpec) => void;
  close: (id: string) => void;
  showToast: (spec: ToastSpec) => void;
}

const OverlayContext = createContext<OverlayApi | null>(null);

export function useSheet(): Pick<OverlayApi, 'open' | 'close'> {
  const ctx = useContext(OverlayContext);
  if (!ctx) throw new Error('useSheet must be used inside SheetHost');
  return ctx;
}

export function useToast(): OverlayApi['showToast'] {
  const ctx = useContext(OverlayContext);
  if (!ctx) throw new Error('useToast must be used inside SheetHost');
  return ctx.showToast;
}

const prio = (s: SheetSpec) => s.priority ?? 0;

/** Custom toast content, rendered as its own component so it can use hooks and live data. */
function ToastContent({ render, control }: { render: (c: ToastControl) => ReactNode; control: ToastControl }) {
  return <>{render(control)}</>;
}

export function SheetHost({ children }: { children: ReactNode }) {
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  const [active, setActive] = useState<SheetSpec | null>(null);
  // Bumped every time a sheet is SHOWN (not when an open one only gets fresh content), so two sheets
  // with the same id in a row (two changed jobs) each animate in instead of staying off-screen.
  const [seq, setSeq] = useState(0);
  const [closing, setClosing] = useState(false);
  const activeRef = useRef<SheetSpec | null>(null);
  const queue = useRef<SheetSpec[]>([]);
  const closingRef = useRef(false);
  useEffect(() => {
    activeRef.current = active;
    closingRef.current = closing;
  });

  /** 0 = closed, 1 = open. A spring may overshoot past 1 for the slight bounce. */
  const presence = useSharedValue(0);
  const drag = useSharedValue(0);
  const sheetHeight = useSharedValue(0);

  const showNext = useCallback(() => {
    queue.current.sort((a, b) => prio(b) - prio(a));
    const next = queue.current.shift() ?? null;
    activeRef.current = next;
    setActive(next);
    if (next) setSeq((n) => n + 1);
    setClosing(false);
    closingRef.current = false;
  }, []);

  const finishClose = useCallback(() => {
    const gone = activeRef.current;
    gone?.onDismiss?.();
    showNext();
  }, [showNext]);

  const animateOut = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    presence.set(
      withTiming(0, { duration: motion.sheetOut, easing: easing.in, ...functional }, (done) => {
        if (done) scheduleOnRN(finishClose);
      }),
    );
  }, [presence, finishClose]);

  const open = useCallback(
    (spec: SheetSpec) => {
      const cur = activeRef.current;
      if (cur?.id === spec.id && !closingRef.current) {
        activeRef.current = spec;
        setActive(spec); // same sheet, fresh callbacks
        return;
      }
      queue.current = queue.current.filter((q) => q.id !== spec.id);
      if (!cur) {
        activeRef.current = spec;
        setActive(spec);
        setSeq((n) => n + 1);
        return;
      }
      queue.current.push(spec);
      // Pre-empt: the open sheet leaves for good, the higher one shows next.
      if (prio(spec) > prio(cur)) animateOut();
    },
    [animateOut],
  );

  const close = useCallback(
    (id: string) => {
      const dropped = queue.current.find((q) => q.id === id);
      if (dropped) {
        queue.current = queue.current.filter((q) => q.id !== id);
        dropped.onDismiss?.();
      }
      if (activeRef.current?.id === id) animateOut();
    },
    [animateOut],
  );

  // Enter animation, once per shown sheet.
  const activeId = active?.id;
  const shown = active ? seq : 0;
  useEffect(() => {
    if (!shown) return;
    drag.set(0);
    presence.set(0);
    presence.set(
      reduced ? withTiming(1, { duration: motion.base, ...functional }) : withSpring(1, { ...sheetSpring, ...functional }),
    );
  }, [shown, reduced, presence, drag]);

  // Android back: closes a non-blocking sheet, does nothing for a blocking one.
  const blocking = !!active?.blocking;
  useEffect(() => {
    if (!activeId) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!blocking) animateOut();
      return true;
    });
    return () => sub.remove();
  }, [activeId, blocking, animateOut]);

  // ---- toast
  const [toast, setToast] = useState<(ToastSpec & { key: number }) | null>(null);
  const toastRef = useRef<(ToastSpec & { key: number }) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastP = useSharedValue(0);

  const endToast = useCallback(
    (expired: boolean) => {
      const t = toastRef.current;
      if (!t) return;
      toastRef.current = null;
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (expired) t.onExpire?.();
      toastP.set(
        withTiming(0, { duration: motion.sheetOut, easing: easing.in, ...functional }, (done) => {
          if (done) scheduleOnRN(setToast, null);
        }),
      );
    },
    [toastP],
  );

  const showToast = useCallback(
    (spec: ToastSpec) => {
      // A replaced toast still commits what it was waiting for (e.g. a report under its Undo window).
      if (toastRef.current) {
        const prev = toastRef.current;
        toastRef.current = null;
        if (toastTimer.current) clearTimeout(toastTimer.current);
        prev.onExpire?.();
      }
      const t = { ...spec, key: Date.now() };
      toastRef.current = t;
      setToast(t);
      toastP.set(0);
      toastP.set(reduced ? withTiming(1, { duration: motion.base, ...functional }) : withSpring(1, { ...sheetSpring, ...functional }));
      toastTimer.current = setTimeout(() => endToast(true), spec.durationMs ?? (spec.action ? motion.undoWindow : motion.toast));
    },
    [toastP, reduced, endToast],
  );

  const toastControl = useMemo<ToastControl>(
    () => ({
      close: () => endToast(true),
      holdFor: (ms: number) => {
        if (!toastRef.current) return;
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => endToast(true), ms);
      },
    }),
    [endToast],
  );

  // An app sent to the background may be killed: commit a pending toast now.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && endToast(true));
    return () => sub.remove();
  }, [endToast]);

  // ---- swipe down (non-blocking only). The detector always wraps the body and is just disabled
  // while blocking, so a sheet that switches `blocking` (voice: awaiting yes/no) keeps its state.
  const pan = usePanGesture({
    enabled: !blocking,
    activeOffsetY: [-10, 10],
    failOffsetX: [-20, 20],
    onUpdate: (e) => {
      drag.set(Math.max(0, e.translationY));
    },
    onDeactivate: (e) => {
      const h = sheetHeight.get() || 1;
      if (drag.get() > h * 0.3 || e.velocityY > 1200) {
        scheduleOnRN(animateOut);
      } else {
        drag.set(withTiming(0, { duration: motion.snapBack, easing: easing.inOut, ...functional }));
      }
    },
  });

  // ---- animated styles
  const behind = useAnimatedStyle(() => {
    const p = Math.min(Math.max(presence.get(), 0), 1);
    if (reduced) return { transform: [{ scale: 1 }] };
    return { transform: [{ translateY: 8 * p }, { scale: 1 - 0.06 * p }] };
  });
  const scrim = useAnimatedStyle(() => ({
    opacity: interpolate(presence.get(), [0, 1], [0, 1], Extrapolation.CLAMP),
  }));
  const sheet = useAnimatedStyle(() => {
    const h = sheetHeight.get() || 1000;
    if (reduced) return { opacity: Math.min(presence.get(), 1), transform: [{ translateY: drag.get() }] };
    return { transform: [{ translateY: (1 - presence.get()) * (h + 40) + drag.get() }] };
  });
  const toastStyle = useAnimatedStyle(() =>
    reduced
      ? { opacity: Math.min(toastP.get(), 1) }
      : { transform: [{ translateY: (1 - toastP.get()) * 160 }], opacity: interpolate(toastP.get(), [0, 0.3], [0, 1], Extrapolation.CLAMP) },
  );

  const api = useMemo(() => ({ open, close, showToast }), [open, close, showToast]);
  const id = active?.id ?? null;

  const sheetBody = active ? (
    <Animated.View
      key={shown}
      onLayout={(e) => sheetHeight.set(e.nativeEvent.layout.height)}
      style={[
        styles.sheet,
        { backgroundColor: colors.surface, paddingBottom: insets.bottom + space[6] },
        sheetChrome(scheme),
        sheet,
      ]}
      accessibilityViewIsModal
      accessibilityLabel={active.accessibilityLabel}
    >
      <View style={[styles.handle, { backgroundColor: colors.line }]} />
      {active.render()}
    </Animated.View>
  ) : null;

  return (
    <OverlayContext.Provider value={api}>
      <View style={[styles.root, { backgroundColor: colors.headerBg }]}>
        <Animated.View
          style={[styles.fill, id && !reduced ? styles.pushed : null, { backgroundColor: colors.bg }, behind]}
          importantForAccessibility={id ? 'no-hide-descendants' : 'auto'}
          accessibilityElementsHidden={!!id}
        >
          {children}
        </Animated.View>

        {active ? (
          <Animated.View style={[styles.overlay, scrim]} pointerEvents={closing ? 'none' : 'auto'}>
            <Pressable
              style={[styles.overlay, { backgroundColor: colors.scrim }]}
              onPress={blocking ? undefined : animateOut}
              accessibilityLabel={blocking ? undefined : t('actions.close')}
              accessible={!blocking}
            />
          </Animated.View>
        ) : null}

        {sheetBody ? <GestureDetector gesture={pan}>{sheetBody}</GestureDetector> : null}

        {toast?.render ? (
          <Animated.View
            key={toast.key}
            style={[
              styles.popup,
              { backgroundColor: colors.surface, bottom: insets.bottom + space[3] },
              scheme === 'day' ? styles.popupShadowDay : { borderWidth: 1, borderColor: colors.line },
              toastStyle,
            ]}
            accessibilityLiveRegion="polite"
          >
            <ToastContent render={toast.render} control={toastControl} />
          </Animated.View>
        ) : toast ? (
          <Animated.View
            key={toast.key}
            style={[styles.toast, { backgroundColor: colors.ink, bottom: insets.bottom + space[4] }, toastStyle]}
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
          >
            <Text style={[styles.toastText, { color: colors.bg }]}>{toast.text}</Text>
            {toast.action ? (
              <Pressable
                onPress={() => {
                  toast.action?.onPress();
                  endToast(false);
                }}
                hitSlop={8}
                accessibilityRole="button"
                style={styles.toastAction}
              >
                <Text style={[styles.toastActionText, { color: scheme === 'day' ? palettes.night.accentSky : palettes.day.brand }]}>
                  {toast.action.label}
                </Text>
              </Pressable>
            ) : null}
          </Animated.View>
        ) : null}
      </View>
    </OverlayContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1, transformOrigin: '50% 0%' },
  pushed: { borderRadius: 28, overflow: 'hidden' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '92%',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: space[6],
    paddingTop: space[3],
  },
  handle: { width: 44, height: 5, borderRadius: 3, alignSelf: 'center', marginBottom: space[4] },
  toast: {
    position: 'absolute',
    left: space[3],
    right: space[3],
    minHeight: 56,
    borderRadius: radius.lg,
    paddingLeft: space[5],
    paddingRight: space[2],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  popup: { position: 'absolute', left: space[3], right: space[3], borderRadius: radius.lg, padding: space[3] },
  popupShadowDay: { boxShadow: '0px 18px 40px rgba(14,22,56,0.28)' },
  toastText: { flex: 1, fontFamily: fonts[600], fontSize: 16, lineHeight: 22, paddingVertical: space[3] },
  toastAction: { minHeight: 48, minWidth: 64, justifyContent: 'center', alignItems: 'center', paddingHorizontal: space[2] },
  toastActionText: { fontFamily: fonts[800], fontSize: 16 },
});
