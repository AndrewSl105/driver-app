import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { formatClockAt, parseWallClock, type ReportCode } from '../../../entities/assignment/core';
import { useAssignment, useAssignments, useSyncStatus } from '../../../entities/assignment';
import { parseCommand, type Command } from '../model/parseCommand';
import { DEMO_PHRASES, demoQueue, phrasePicker, recognizer } from '../model/recognizer';
import { NOT_UNDERSTOOD, planCommand, type VoiceCard, type VoiceIcon, type VoicePlan, type VoiceTone } from '../model/voicePlan';
import { dialDispatch } from '../../../shared/ui/CallRow';
import { haptics } from '../../../shared/lib/haptics';
import { fonts, functional, radius, space, useTheme } from '../../../shared/ui/theme';
import { voiceReplies } from '../model/voiceReplies';
import { VoiceWaveform } from './VoiceWaveform';
import { actionCopy } from '../../../shared/lib/copy';
import { t as sharedT } from '../../../shared/i18n';
import { t } from '../i18n';

export const VOICE_SHEET_ID = 'voice';
const UNDO_MS = 3000;

/** What the sheet may do to the trip: exactly the functions the screen's buttons call. */
export interface VoiceActions {
  checkIn: (index: number) => void;
  undoCheckIn: (index: number) => void;
  sendReport: (code: ReportCode) => string | null;
  cancelReport: (reportId: string) => void;
  reportBreakdown: () => void;
  completeTrip: () => void;
}

type StateTone = 'listening' | 'done' | 'ask' | 'miss';
interface Shown {
  state: { tone: StateTone; text: string };
  transcript: string;
  final: boolean;
  card: (VoiceCard & { reportId?: string }) | null;
  cardKey: number;
  reply: string | null;
  buttons: null | 'undo' | 'confirm' | 'retry';
  confirmTone: 'danger' | 'success';
  countdownKey: number | null;
}

const INITIAL: Shown = {
  state: { tone: 'listening', text: t('sheet.state.listening') },
  transcript: '',
  final: false,
  card: null,
  cardKey: 0,
  reply: null,
  buttons: null,
  confirmTone: 'danger',
  countdownKey: null,
};

const ICON: Record<VoiceIcon, keyof typeof MaterialCommunityIcons.glyphMap> = {
  checkin: 'map-marker-check-outline',
  late: 'clock-alert-outline',
  traffic: 'car-multiple',
  passenger: 'account-alert-outline',
  breakdown: 'wrench-outline',
  complete: 'flag-checkered',
  next: 'compass-outline',
  call: 'phone-outline',
  undo: 'undo',
  info: 'information-outline',
  unknown: 'help',
};

/**
 * The listening sheet. Recognition is simulated (recognizer.ts); parsing (parseCommand) and the
 * decision (planCommand) are real and pure; every effect goes through `actions`, the same
 * functions the buttons on the trip screen call.
 */
export function VoiceSheet({
  assignmentId,
  dispatchPhone,
  actions,
  onBlockingChange,
  onClose,
}: {
  assignmentId: string;
  dispatchPhone?: string;
  actions: VoiceActions;
  /** While awaiting yes/no the backdrop must not close the sheet. */
  onBlockingChange: (blocking: boolean) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const a = useAssignment(assignmentId);
  const { assignments, outbox } = useAssignments();
  const { offline } = useSyncStatus();
  const picker = useSyncExternalStore(phrasePicker.subscribe, phrasePicker.get, phrasePicker.get);

  const [shown, setShown] = useState<Shown>(INITIAL);
  const patch = useCallback((p: Partial<Shown>) => setShown((s) => ({ ...s, ...p })), []);

  // Latest values for the recognizer callbacks.
  const live = useRef({ a, assignments, actions, dispatchPhone });
  useEffect(() => {
    live.current = { a, assignments, actions, dispatchPhone };
  });
  const pending = useRef<{ cmd: Command } | null>(null);
  const undoRef = useRef<(() => void) | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closed = useRef(false);

  const clearClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const closeIn = useCallback(
    (ms: number) => {
      clearClose();
      closeTimer.current = setTimeout(() => {
        closed.current = true;
        recognizer.stop();
        onClose();
      }, ms);
    },
    [onClose],
  );

  const reply = (text: string) => {
    voiceReplies.say(text);
    return text;
  };

  const listen = useCallback(
    (state: Shown['state'] = { tone: 'listening', text: t('sheet.state.listening') }, reset = true) => {
      if (closed.current) return;
      if (reset) {
        clearClose();
        patch({ ...INITIAL, state, cardKey: 0 });
      }
      recognizer.start();
    },
    [patch],
  );

  const setAwaiting = useCallback(
    (cmd: Command | null) => {
      pending.current = cmd ? { cmd } : null;
      onBlockingChange(!!cmd);
    },
    [onBlockingChange],
  );

  // ---- running a plan
  const runPlan = useCallback(
    (plan: VoicePlan, cmd: Command) => {
      const { a: job, actions: act } = live.current;
      if (!job) return;
      const bump = (s: Shown) => s.cardKey + 1;
      switch (plan.kind) {
        case 'act': {
          haptics.voiceAction();
          let undo: () => void;
          let reportId: string | undefined;
          if (plan.effect.type === 'checkin') {
            const index = plan.effect.index;
            act.checkIn(index);
            undo = () => act.undoCheckIn(index);
          } else {
            const id = act.sendReport(plan.effect.code);
            if (!id) return;
            reportId = id;
            undo = () => act.cancelReport(id);
          }
          undoRef.current = undo;
          setShown((s) => ({
            ...s,
            state: { tone: 'done', text: plan.effect.type === 'checkin' ? t('sheet.state.done') : t('sheet.state.sent') },
            card: { ...plan.card, reportId },
            cardKey: bump(s),
            reply: reply(plan.reply),
            buttons: 'undo',
            countdownKey: Date.now(),
          }));
          // The mic stays open during the Undo window, so "undo" can be said too.
          recognizer.start();
          closeIn(UNDO_MS);
          return;
        }
        case 'confirm':
          setAwaiting(cmd);
          setShown((s) => ({
            ...s,
            state: { tone: 'ask', text: t('sheet.state.ask') },
            card: plan.card,
            cardKey: bump(s),
            reply: reply(plan.reply),
            buttons: 'confirm',
            confirmTone: plan.effect.type === 'breakdown' ? 'danger' : 'success',
            countdownKey: null,
          }));
          recognizer.start();
          return;
        case 'answer':
          if (plan.call) {
            haptics.voiceAction();
            dialDispatch(plan.call);
          }
          setShown((s) => ({
            ...s,
            state: plan.card.tone === 'muted' ? { tone: 'miss', text: t('sheet.state.notNow') } : { tone: 'done', text: plan.call ? t('sheet.state.calling') : t('sheet.state.answer') },
            card: plan.card,
            cardKey: bump(s),
            reply: reply(plan.reply),
            buttons: null,
            countdownKey: null,
          }));
          closeIn(3200);
          return;
        case 'undo':
          return;
        case 'none':
          setShown((s) => ({
            ...s,
            state: { tone: 'miss', text: t('sheet.state.missed') },
            card: plan.card,
            cardKey: bump(s),
            reply: reply(plan.reply),
            buttons: 'retry',
            countdownKey: null,
          }));
      }
    },
    [closeIn, setAwaiting],
  );

  const answerConfirm = useCallback(
    (yes: boolean) => {
      const asked = pending.current;
      if (!asked) return;
      setAwaiting(null);
      recognizer.stop();
      const { a: job, assignments: all, actions: act, dispatchPhone: phone } = live.current;
      if (!job) return;
      if (!yes) {
        setShown((s) => ({
          ...s,
          state: { tone: 'miss', text: t('sheet.state.cancelled') },
          card: { tone: 'muted', icon: 'info', title: t('sheet.cancelled.title'), sub: t('sheet.cancelled.sub') },
          cardKey: s.cardKey + 1,
          reply: reply(t('sheet.cancelled.reply')),
          buttons: null,
        }));
        closeIn(1400);
        return;
      }
      // Re-check: a dispatcher change (or a report from the buttons) may have landed while asking.
      const again = planCommand(asked.cmd, job, { all, nowMs: Date.now(), dispatchPhone: phone });
      if (again.kind !== 'confirm') {
        runPlan(again, asked.cmd);
        return;
      }
      if (again.effect.type === 'breakdown') {
        act.reportBreakdown();
        setShown((s) => ({
          ...s,
          state: { tone: 'done', text: t('sheet.state.sent') },
          card: { tone: 'danger', icon: 'breakdown', title: t('sheet.breakdown.title'), sub: t('sheet.breakdown.sub') },
          cardKey: s.cardKey + 1,
          reply: reply(t('sheet.breakdown.reply')),
          buttons: null,
        }));
      } else {
        act.completeTrip();
        haptics.tripCompleted();
        setShown((s) => ({
          ...s,
          state: { tone: 'done', text: t('sheet.state.done') },
          card: { tone: 'success', icon: 'complete', title: t('sheet.completed.title'), sub: t('sheet.completed.sub') },
          cardKey: s.cardKey + 1,
          reply: reply(t('sheet.completed.reply')),
          buttons: null,
        }));
      }
      closeIn(3000);
    },
    [closeIn, runPlan, setAwaiting],
  );

  const handleFinal = useCallback(
    (text: string) => {
      if (closed.current) return;
      const heard = text.trim();
      const awaiting = !!pending.current;
      const inUndoWindow = !!undoRef.current && !!closeTimer.current;
      if (!heard) {
        if (awaiting) {
          // Silence while asking: keep waiting (only yes / no, or the buttons, end it).
          patch({ state: { tone: 'ask', text: t('sheet.state.ask') } });
          recognizer.start();
        } else if (!inUndoWindow) {
          patch({ transcript: '', final: true });
          runPlan(NOT_UNDERSTOOD, { intent: 'none' });
        }
        return;
      }
      patch({ transcript: heard, final: true });
      const cmd = parseCommand(heard, { awaitingConfirm: awaiting });

      if (awaiting) {
        if (cmd.intent === 'yes' || cmd.intent === 'no') {
          answerConfirm(cmd.intent === 'yes');
          return;
        }
        patch({ state: { tone: 'ask', text: t('sheet.state.ask') }, reply: reply(t('sheet.pleaseYesNo')) });
        recognizer.start();
        return;
      }

      if (cmd.intent === 'undo') {
        const undo = undoRef.current;
        undoRef.current = null;
        clearClose();
        recognizer.stop();
        if (undo && inUndoWindow) {
          undo();
          haptics.voiceAction();
          setShown((s) => ({
            ...s,
            state: { tone: 'done', text: t('sheet.state.undone') },
            card: { tone: 'muted', icon: 'undo', title: t('sheet.undone.title'), sub: t('sheet.undone.sub') },
            cardKey: s.cardKey + 1,
            reply: reply(t('sheet.undone.reply')),
            buttons: null,
            countdownKey: null,
          }));
          closeIn(1200);
        } else {
          setShown((s) => ({
            ...s,
            state: { tone: 'miss', text: t('sheet.state.nothingToUndo') },
            card: null,
            reply: reply(t('sheet.nothingToUndoReply')),
            buttons: null,
            countdownKey: null,
          }));
          closeIn(1600);
        }
        return;
      }

      // A new command: the previous action (if any) stays done.
      undoRef.current = null;
      clearClose();
      const { a: job, assignments: all, dispatchPhone: phone } = live.current;
      if (!job) return;
      runPlan(planCommand(cmd, job, { all, nowMs: Date.now(), dispatchPhone: phone }), cmd);
    },
    [patch, answerConfirm, runPlan, closeIn],
  );

  // ---- recognizer wiring: once per mount
  useEffect(() => {
    closed.current = false;
    recognizer.onPartial((text) => {
      if (!closed.current) patch({ transcript: text, final: false, ...(pending.current ? { state: { tone: 'listening', text: t('sheet.state.listeningYesNo') } } : {}) });
    });
    recognizer.onFinal((text) => handleFinal(text));
    recognizer.start(); // the state already starts at "Listening…"
    const q = demoQueue.take();
    const timer = q ? setTimeout(() => phrasePicker.say(q), 500) : null;
    return () => {
      closed.current = true;
      if (timer) clearTimeout(timer);
      clearClose();
      recognizer.stop();
      recognizer.onPartial(() => {});
      recognizer.onFinal(() => {});
      voiceReplies.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Keep the final handler current (it closes over fresh callbacks).
  useEffect(() => {
    recognizer.onFinal((text) => handleFinal(text));
  }, [handleFinal]);

  const undoTap = () => {
    const undo = undoRef.current;
    if (!undo) return;
    // A parser input, not display text: it must match the "undo" rule in parseCommand.
    handleFinal('Undo');
  };

  // ---- live delivery line for a report
  let sub = shown.card?.sub ?? '';
  if (shown.card?.reportId && a) {
    const id = shown.card.reportId;
    const queued = outbox.some((o) => o.opId === id);
    const report = a.reports?.find((r) => r.id === id);
    const offset = parseWallClock(a.start.time).offsetMinutes;
    const delivery = queued
      ? offline
        ? t('sheet.delivery.waiting')
        : t('sheet.delivery.sending')
      : report
        ? t('sheet.delivery.deliveredAt', { time: formatClockAt(report.at, offset) })
        : t('sheet.delivery.delivered');
    sub = sub ? t('sheet.delivery.withSub', { delivery, sub }) : delivery;
  }

  const stateColor = { listening: colors.accentSky, done: colors.success, ask: colors.danger, miss: colors.inkMuted }[shown.state.tone];
  const listening = picker.listening || picker.hearing;
  const showPicker = picker.listening && !picker.hearing;

  return (
    <View accessibilityViewIsModal>
      <View style={styles.stateRow} accessibilityLiveRegion="polite">
        <BlinkDot color={stateColor} blink={shown.state.tone === 'listening'} />
        <Text style={[styles.state, { color: stateColor }]}>{shown.state.text}</Text>
      </View>

      <View style={styles.transcriptBox}>
        <Text style={[styles.transcript, { color: colors.ink }]} accessibilityLiveRegion="polite">
          {shown.final ? (shown.transcript ? t('sheet.transcript', { text: shown.transcript }) : '') : shown.transcript}
          {!shown.final && listening ? <Caret color={colors.accentSky} /> : null}
        </Text>
      </View>

      <VoiceWaveform active={listening} color={colors.accentSky} />

      {shown.card ? <IntentCard key={shown.cardKey} card={shown.card} sub={sub} /> : null}

      {shown.countdownKey ? <Countdown key={shown.countdownKey} color={colors.success} track={colors.line} /> : null}

      {shown.reply ? (
        <View style={styles.reply}>
          <MaterialCommunityIcons name="volume-high" size={22} color={colors.accentSky} />
          <Text style={[styles.replyText, { color: colors.ink }]}>{shown.reply}</Text>
        </View>
      ) : null}

      {shown.buttons === 'undo' ? (
        <SheetButton label={t('sheet.buttons.undo')} onPress={undoTap} bg={colors.surface2} fg={colors.ink} />
      ) : shown.buttons === 'confirm' ? (
        <View style={styles.btnRow}>
          <SheetButton label={t('sheet.buttons.no')} onPress={() => answerConfirm(false)} bg={colors.surface2} fg={colors.ink} flex />
          <SheetButton
            label={t('sheet.buttons.yes')}
            onPress={() => answerConfirm(true)}
            bg={shown.confirmTone === 'danger' ? colors.danger : colors.success}
            fg="#ffffff"
            flex
          />
        </View>
      ) : shown.buttons === 'retry' ? (
        <SheetButton label={actionCopy.tryAgain} onPress={() => listen()} bg={colors.surface2} fg={colors.ink} />
      ) : null}

      {showPicker ? <PhrasePicker /> : null}
    </View>
  );
}

// ---------------------------------------------------------------- pieces

function BlinkDot({ color, blink }: { color: string; blink: boolean }) {
  const reduced = useReducedMotion();
  const o = useSharedValue(1);
  useEffect(() => {
    cancelAnimation(o);
    o.set(1);
    if (!blink || reduced) return;
    o.set(withRepeat(withSequence(withTiming(0.3, { duration: 500 }), withTiming(1, { duration: 500 })), -1));
    return () => cancelAnimation(o);
  }, [blink, reduced, o]);
  const style = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[styles.dot, { backgroundColor: color }, style]} />;
}

function Caret({ color }: { color: string }) {
  // A text glyph, so it flows inline with the transcript on every platform.
  return <Text style={{ color, fontFamily: fonts[400] }}>▍</Text>;
}

function IntentCard({ card, sub }: { card: VoiceCard; sub: string }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withSpring(1, { damping: 12, stiffness: 240, ...functional }));
  }, [p, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: Math.min(1, p.get() * 1.5), transform: [{ scale: 0.95 + 0.05 * p.get() }] }));
  const tile: Record<VoiceTone, { bg: string; fg: string }> = {
    brand: { bg: colors.brand, fg: colors.onBrand },
    warn: { bg: colors.warn, fg: colors.onWarn },
    danger: { bg: colors.danger, fg: '#ffffff' },
    success: { bg: colors.success, fg: '#ffffff' },
    muted: { bg: colors.line, fg: colors.ink },
  };
  const tint = tile[card.tone];
  return (
    <Animated.View style={[styles.card, { backgroundColor: colors.surface2 }, style]} accessible accessibilityLabel={sharedT('joinTitleBody', { title: card.title, body: sub })}>
      <View style={[styles.icon, { backgroundColor: tint.bg }]}>
        <MaterialCommunityIcons name={ICON[card.icon]} size={24} color={tint.fg} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.cardTitle, { color: colors.ink }]}>{card.title}</Text>
        {sub ? <Text style={[styles.cardSub, { color: colors.inkMuted }]}>{sub}</Text> : null}
      </View>
    </Animated.View>
  );
}

function Countdown({ color, track }: { color: string; track: string }) {
  const p = useSharedValue(1);
  useEffect(() => {
    p.set(withTiming(0, { duration: UNDO_MS, easing: Easing.linear, ...functional }));
  }, [p]);
  const style = useAnimatedStyle(() => ({ width: `${p.get() * 100}%` }));
  return (
    <View style={[styles.cd, { backgroundColor: track }]}>
      <Animated.View style={[styles.cdFill, { backgroundColor: color }, style]} />
    </View>
  );
}

function SheetButton({ label, onPress, bg, fg, flex }: { label: string; onPress: () => void; bg: string; fg: string; flex?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, { backgroundColor: bg }, flex && { flex: 1 }, pressed && { opacity: 0.85 }]}
    >
      <Text style={[styles.btnText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

/** Demo mode: what the "driver says". Feeds the mock recognizer; hidden while it's not listening. */
function PhrasePicker() {
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const say = () => {
    const v = text.trim();
    if (v && phrasePicker.say(v)) setText('');
  };
  return (
    <View style={[styles.picker, { borderColor: colors.line }]}>
      <Text style={[styles.pickerLabel, { color: colors.inkMuted }]}>{t('sheet.picker.label')}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} keyboardShouldPersistTaps="handled">
        {DEMO_PHRASES.map((p) => (
          <PhraseChip key={p} phrase={p} onPress={() => phrasePicker.say(p)} />
        ))}
      </ScrollView>
      <View style={styles.sayRow}>
        <TextInput
          value={text}
          onChangeText={setText}
          onSubmitEditing={say}
          placeholder={t('sheet.picker.placeholder')}
          placeholderTextColor={colors.inkMuted}
          returnKeyType="send"
          autoCorrect={false}
          style={[styles.sayInput, { borderColor: colors.line, color: colors.ink, backgroundColor: colors.surface }]}
          accessibilityLabel={t('sheet.picker.placeholder')}
        />
        <SheetButton label={t('sheet.buttons.say')} onPress={say} bg={colors.brand} fg={colors.onBrand} />
      </View>
    </View>
  );
}

export function PhraseChip({ phrase, onPress }: { phrase: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('sheet.picker.chipA11y', { phrase })}
      style={({ pressed }) => [styles.chip, { borderColor: colors.line, backgroundColor: pressed ? colors.surface2 : colors.surface }]}
    >
      <Text style={[styles.chipText, { color: colors.ink }]}>{phrase}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  dot: { width: 9, height: 9, borderRadius: 5 },
  state: { fontFamily: fonts[800], fontSize: 13, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  transcriptBox: { minHeight: 72, marginTop: space[3], marginBottom: space[1], justifyContent: 'flex-start' },
  transcript: { fontFamily: fonts[700], fontSize: 24, lineHeight: 30 },
  card: { flexDirection: 'row', alignItems: 'center', gap: space[3], padding: 14, borderRadius: 18, marginBottom: space[3] },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontFamily: fonts[800], fontSize: 17, lineHeight: 22 },
  cardSub: { fontFamily: fonts[600], fontSize: 13, lineHeight: 17, marginTop: 1 },
  cd: { height: 4, borderRadius: 2, overflow: 'hidden', marginBottom: space[3] },
  cdFill: { height: '100%' },
  reply: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginBottom: space[3] },
  replyText: { flex: 1, fontFamily: fonts[600], fontSize: 15, lineHeight: 21 },
  btnRow: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 60, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space[5] },
  btnText: { fontFamily: fonts[700], fontSize: 17 },
  picker: { marginTop: space[4], paddingTop: space[3], borderTopWidth: 1, borderStyle: 'dashed', gap: space[2] },
  pickerLabel: { fontFamily: fonts[700], fontSize: 12, letterSpacing: 0.5, textTransform: 'uppercase' },
  chips: { gap: space[2], paddingRight: space[4] },
  chip: { minHeight: 44, borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, justifyContent: 'center' },
  chipText: { fontFamily: fonts[600], fontSize: 15 },
  sayRow: { flexDirection: 'row', gap: space[2], alignItems: 'center' },
  sayInput: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, paddingHorizontal: 14, fontFamily: fonts[500], fontSize: 16 },
});
