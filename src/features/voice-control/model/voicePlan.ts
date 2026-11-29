/**
 * What a voice command does on this trip, right now: pure, testable, no React or RN.
 *
 * The planner applies the SAME guards the buttons rely on (canCheckIn, nextStopIndex, canTransition,
 * advanceBlockedReason, the report cooldown) and only describes the effect. The screen then runs it
 * through the same functions the buttons call. A plan that wouldn't change anything is answered,
 * never reported as done.
 *
 *  act      · reversible, runs at once with a 3 s Undo (check in, late, traffic, passenger)
 *  confirm  · irreversible, asks yes / no first (breakdown, complete)
 *  answer   · a question or a refusal ("Not yet. Check in at the drop-off first."), maybe with a call
 *  undo     · resolved by the screen, which knows the last undoable voice action
 *  none     · "Sorry, I didn't get that"
 */
import { activeReport, advanceBlockedReason, type Assignment, type AssignmentStatus, canCheckIn, canTransition, formatClockAt, nextStopIndex, openBreakdown, parseWallClock, REPORT_LABEL, type ReportCode } from '../../../entities/assignment/core';
import { formatPhone } from '../../../shared/lib/phone';
import type { Command } from './parseCommand';
import { t } from '../i18n';
import { plural } from '../../../shared/lib/i18n';

export type VoiceTone = 'brand' | 'warn' | 'danger' | 'success' | 'muted';
export type VoiceIcon = 'checkin' | 'late' | 'traffic' | 'passenger' | 'breakdown' | 'complete' | 'next' | 'call' | 'undo' | 'info' | 'unknown';

export interface VoiceCard {
  tone: VoiceTone;
  icon: VoiceIcon;
  title: string;
  sub: string;
}

export type ActEffect = { type: 'checkin'; index: number } | { type: 'report'; code: ReportCode };
export type ConfirmEffect = { type: 'breakdown' } | { type: 'complete' };

export type VoicePlan =
  | { kind: 'act'; effect: ActEffect; card: VoiceCard; reply: string }
  | { kind: 'confirm'; effect: ConfirmEffect; card: VoiceCard; reply: string }
  | { kind: 'answer'; card: VoiceCard; reply: string; call?: string }
  | { kind: 'undo' }
  | { kind: 'none'; card: VoiceCard; reply: string };

export interface PlanContext {
  /** All of the driver's jobs (advanceBlockedReason looks across jobs). */
  all: readonly Assignment[];
  nowMs: number;
  dispatchPhone?: string;
}

/** Voice is offered only while the trip is under way. */
export const VOICE_STATUSES: readonly AssignmentStatus[] = ['on_the_way', 'arrived_at_pickup', 'in_progress'];
export const voiceAvailable = (a: Pick<Assignment, 'status'>) => VOICE_STATUSES.includes(a.status);

export const EXAMPLES = t('plan.examples');

export const NOT_UNDERSTOOD: VoicePlan = {
  kind: 'none',
  card: { tone: 'muted', icon: 'unknown', title: t('plan.notUnderstood.title'), sub: EXAMPLES },
  reply: t('plan.notUnderstood.reply'),
};

const REPORT_FOR: Record<'late' | 'traffic' | 'passenger', ReportCode> = {
  late: 'delay_10',
  traffic: 'traffic',
  passenger: 'passenger_issue',
};
type ReportIntent = 'late' | 'traffic' | 'passenger';
const reportTitle = (intent: ReportIntent) => t(`plan.reports.${intent}.title`);
const reportReply = (intent: ReportIntent) => t(`plan.reports.${intent}.reply`);

/** What's actually next on this job, for "what's next?" and for a check-in with nothing to check in. */
export function whatsNext(a: Assignment): { card: VoiceCard; reply: string } {
  const n = a.itinerary.length;
  if (a.status !== 'in_progress') {
    const pickup = a.start.place;
    const at = parseWallClock(a.start.time).time;
    return {
      card: { tone: 'brand', icon: 'next', title: t('plan.next.pickupTitle', { time: at }), sub: t('plan.next.pickupSub', { place: pickup }) },
      reply: t('plan.next.pickupReply', { place: pickup, time: at }),
    };
  }
  const next = nextStopIndex(a);
  if (next < 0) {
    return {
      card: { tone: 'brand', icon: 'next', title: t('plan.next.allDoneTitle'), sub: t('plan.next.allDoneSub') },
      reply: t('plan.next.allDoneReply'),
    };
  }
  const s = a.itinerary[next];
  return {
    card: {
      tone: 'brand',
      icon: 'next',
      title: t('plan.next.stopTitle', { stop: s.stop, time: s.time }),
      sub: t(next === n - 1 ? 'plan.next.dropOffSub' : 'plan.next.nextStopSub', { n: next + 1, total: n }),
    },
    reply: t('plan.next.stopReply', { stop: s.stop, time: s.time }),
  };
}

/** The minutes worth showing as heard: not for a plain "late", which already means ~10 min. */
function heardMinutes(intent: ReportIntent, minutes?: number): number | undefined {
  // Reports carry only a code: the minutes are shown as heard, never claimed as sent.
  return minutes && !(intent === 'late' && minutes === 10) ? minutes : undefined;
}

export function planCommand(cmd: Command, a: Assignment, ctx: PlanContext): VoicePlan {
  if (cmd.intent === 'none' || cmd.intent === 'yes' || cmd.intent === 'no') return NOT_UNDERSTOOD;
  if (cmd.intent === 'undo') return { kind: 'undo' };
  const offset = parseWallClock(a.start.time).offsetMinutes;

  if (!voiceAvailable(a)) {
    return {
      kind: 'answer',
      card: { tone: 'muted', icon: 'info', title: t('plan.off.title'), sub: t('plan.off.sub') },
      reply: t('plan.off.reply'),
    };
  }

  switch (cmd.intent) {
    case 'checkin': {
      const index = nextStopIndex(a);
      if (!canCheckIn(a, index)) return { kind: 'answer', ...whatsNext(a) };
      const stop = a.itinerary[index];
      const after = a.itinerary[index + 1];
      return {
        kind: 'act',
        effect: { type: 'checkin', index },
        card: {
          tone: 'success',
          icon: 'checkin',
          title: t('plan.checkin.title', { stop: stop.stop }),
          sub: after ? t('plan.checkin.sub', { stop: after.stop, time: after.time }) : t('plan.checkin.subLast'),
        },
        reply: after ? t('plan.checkin.reply', { stop: stop.stop, next: after.stop }) : t('plan.checkin.replyLast', { stop: stop.stop }),
      };
    }

    case 'late':
    case 'traffic':
    case 'passenger': {
      const code = REPORT_FOR[cmd.intent];
      const already = activeReport(a.reports, code, ctx.nowMs);
      if (already) {
        return {
          kind: 'answer',
          card: {
            tone: 'warn',
            icon: cmd.intent,
            title: t('plan.already.title', { title: reportTitle(cmd.intent) }),
            sub: t('plan.already.sub', { time: formatClockAt(already.at, offset) }),
          },
          reply: t('plan.already.reply', { time: formatClockAt(already.at, offset) }),
        };
      }
      const heard = heardMinutes(cmd.intent, cmd.intent === 'passenger' ? undefined : cmd.minutes);
      const title = reportTitle(cmd.intent);
      return {
        kind: 'act',
        effect: { type: 'report', code },
        // The sheet puts the live delivery state ("Delivered · 15:41") in front of this sub.
        card: {
          tone: 'warn',
          icon: cmd.intent,
          title: heard ? t('plan.heardTitle', { title, n: heard }) : title,
          sub: heard ? t('plan.sentAs', { label: REPORT_LABEL[code] }) : '',
        },
        reply: reportReply(cmd.intent),
      };
    }

    case 'breakdown': {
      const open = openBreakdown(a.reports);
      if (open) {
        return {
          kind: 'answer',
          card: { tone: 'danger', icon: 'breakdown', title: t('plan.breakdown.alreadyTitle'), sub: t('plan.breakdown.alreadySub', { time: formatClockAt(open.at, offset) }) },
          reply: t('plan.breakdown.alreadyReply'),
        };
      }
      return {
        kind: 'confirm',
        effect: { type: 'breakdown' },
        card: { tone: 'danger', icon: 'breakdown', title: t('plan.breakdown.askTitle'), sub: t('plan.breakdown.askSub') },
        reply: t('plan.breakdown.askReply'),
      };
    }

    case 'complete': {
      const next = nextStopIndex(a);
      const ready = a.status === 'in_progress' && next === -1 && canTransition(a.status, 'completed') && advanceBlockedReason(a, ctx.all) === null;
      if (!ready) {
        const blocked = a.status === 'in_progress' && next === -1;
        return {
          kind: 'answer',
          card: {
            tone: 'muted',
            icon: 'info',
            title: blocked ? t('plan.complete.blockedTitle') : t('plan.complete.notDoneTitle'),
            sub: blocked
              ? t('plan.complete.blockedSub')
              : a.status === 'in_progress'
                ? t('plan.complete.atStop', { n: next + 1, total: a.itinerary.length })
                : t('plan.complete.notStarted'),
          },
          reply: blocked ? t('plan.complete.blockedReply') : t('plan.complete.notDoneReply'),
        };
      }
      const onBoard = a.boarded ?? a.passengers;
      return {
        kind: 'confirm',
        effect: { type: 'complete' },
        card: { tone: 'success', icon: 'complete', title: t('plan.complete.askTitle'), sub: t(`plan.complete.askSub${plural(onBoard)}`, { n: onBoard }) },
        reply: t('plan.complete.askReply'),
      };
    }

    case 'next':
      return { kind: 'answer', ...whatsNext(a) };

    case 'call':
      if (!ctx.dispatchPhone) {
        return {
          kind: 'answer',
          card: { tone: 'muted', icon: 'call', title: t('plan.call.noNumberTitle'), sub: t('plan.call.noNumberSub') },
          reply: t('plan.call.noNumberReply'),
        };
      }
      return {
        kind: 'answer',
        card: { tone: 'brand', icon: 'call', title: t('plan.call.callingTitle'), sub: formatPhone(ctx.dispatchPhone) },
        reply: t('plan.call.callingReply'),
        call: ctx.dispatchPhone,
      };
  }
}
