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
import { canCheckIn, nextStopIndex } from '../domain/itinerary';
import { formatPhone } from '../domain/phone';
import { activeReport, openBreakdown, REPORT_LABEL } from '../domain/reports';
import { formatClockAt, parseWallClock } from '../domain/schedule';
import { advanceBlockedReason, canTransition } from '../domain/status';
import type { Assignment, AssignmentStatus, ReportCode } from '../domain/types';
import type { Command } from './parseCommand';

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

export const EXAMPLES = 'Try “arrived”, “running late”, “what’s next?”';

export const NOT_UNDERSTOOD: VoicePlan = {
  kind: 'none',
  card: { tone: 'muted', icon: 'unknown', title: 'Sorry, I didn’t get that', sub: EXAMPLES },
  reply: 'Sorry, I didn’t get that.',
};

const REPORT_FOR: Record<'late' | 'traffic' | 'passenger', ReportCode> = {
  late: 'delay_10',
  traffic: 'traffic',
  passenger: 'passenger_issue',
};
const REPORT_TITLE: Record<'late' | 'traffic' | 'passenger', string> = {
  late: 'Running late',
  traffic: 'Stuck in traffic',
  passenger: 'Passenger issue',
};
const REPORT_REPLY: Record<'late' | 'traffic' | 'passenger', string> = {
  late: 'Told dispatch you’re running late.',
  traffic: 'Told dispatch you’re stuck in traffic.',
  passenger: 'Told dispatch about a passenger issue. They will call back.',
};

/** What's actually next on this job, for "what's next?" and for a check-in with nothing to check in. */
export function whatsNext(a: Assignment): { card: VoiceCard; reply: string } {
  const n = a.itinerary.length;
  if (a.status !== 'in_progress') {
    const pickup = a.start.place;
    const at = parseWallClock(a.start.time).time;
    return {
      card: { tone: 'brand', icon: 'next', title: `Pickup · ${at}`, sub: `${pickup} · start the trip there` },
      reply: `The trip hasn’t started yet. Pickup at ${pickup}, ${at}.`,
    };
  }
  const next = nextStopIndex(a);
  if (next < 0) {
    return {
      card: { tone: 'brand', icon: 'next', title: 'All stops done', sub: 'Say “complete trip” when everyone is off' },
      reply: 'All stops are done. Say complete trip when everyone is off.',
    };
  }
  const s = a.itinerary[next];
  return {
    card: { tone: 'brand', icon: 'next', title: `${s.stop} · ${s.time}`, sub: `${next === n - 1 ? 'Drop-off' : 'Next stop'} · stop ${next + 1} of ${n}` },
    reply: `Next stop: ${s.stop}, planned at ${s.time}.`,
  };
}

function minutesNote(intent: 'late' | 'traffic' | 'passenger', minutes?: number): string {
  // Reports carry only a code: the minutes are shown as heard, never claimed as sent.
  return minutes && !(intent === 'late' && minutes === 10) ? ` · ~${minutes} min heard` : '';
}

export function planCommand(cmd: Command, a: Assignment, ctx: PlanContext): VoicePlan {
  if (cmd.intent === 'none' || cmd.intent === 'yes' || cmd.intent === 'no') return NOT_UNDERSTOOD;
  if (cmd.intent === 'undo') return { kind: 'undo' };
  const offset = parseWallClock(a.start.time).offsetMinutes;

  if (!voiceAvailable(a)) {
    return {
      kind: 'answer',
      card: { tone: 'muted', icon: 'info', title: 'Voice is off for this job', sub: 'It works while a trip is under way' },
      reply: 'Voice commands work while a trip is under way.',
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
          title: `Checked in · ${stop.stop}`,
          sub: after ? `Next: ${after.stop} at ${after.time}` : 'Drop-off reached · say “complete trip”',
        },
        reply: after ? `Checked in at ${stop.stop}. Next stop ${after.stop}.` : `Checked in at ${stop.stop}. Say complete trip when everyone is off.`,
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
          card: { tone: 'warn', icon: cmd.intent, title: `${REPORT_TITLE[cmd.intent]} · already sent`, sub: `Sent at ${formatClockAt(already.at, offset)} · dispatch knows` },
          reply: `Already sent at ${formatClockAt(already.at, offset)}. Dispatch knows.`,
        };
      }
      const minutes = cmd.intent === 'passenger' ? undefined : cmd.minutes;
      return {
        kind: 'act',
        effect: { type: 'report', code },
        // The sheet puts the live delivery state ("Delivered · 15:41") in front of this sub.
        card: {
          tone: 'warn',
          icon: cmd.intent,
          title: REPORT_TITLE[cmd.intent] + minutesNote(cmd.intent, minutes),
          sub: minutesNote(cmd.intent, minutes) ? `sent as “${REPORT_LABEL[code]}”` : '',
        },
        reply: REPORT_REPLY[cmd.intent],
      };
    }

    case 'breakdown': {
      const open = openBreakdown(a.reports);
      if (open) {
        return {
          kind: 'answer',
          card: { tone: 'danger', icon: 'breakdown', title: 'Breakdown already reported', sub: `At ${formatClockAt(open.at, offset)} · dispatch will call you` },
          reply: 'The breakdown is already reported. Dispatch will call you.',
        };
      }
      return {
        kind: 'confirm',
        effect: { type: 'breakdown' },
        card: { tone: 'danger', icon: 'breakdown', title: 'Report a breakdown?', sub: 'Dispatch will call you right away' },
        reply: 'Report a breakdown? Say yes or no.',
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
            title: blocked ? 'Confirm the dispatch change first' : 'Drop-off not checked in',
            sub: blocked ? 'Then complete the trip' : a.status === 'in_progress' ? `You’re at stop ${next + 1} of ${a.itinerary.length}` : 'The trip hasn’t started yet',
          },
          reply: blocked ? 'Not yet. Confirm the dispatch change first.' : 'Not yet. Check in at the drop-off first.',
        };
      }
      const onBoard = a.boarded ?? a.passengers;
      return {
        kind: 'confirm',
        effect: { type: 'complete' },
        card: { tone: 'success', icon: 'complete', title: 'Complete the trip?', sub: `${onBoard} passengers · can’t be undone` },
        reply: 'Complete the trip? Say yes or no.',
      };
    }

    case 'next':
      return { kind: 'answer', ...whatsNext(a) };

    case 'call':
      if (!ctx.dispatchPhone) {
        return { kind: 'answer', card: { tone: 'muted', icon: 'call', title: 'No dispatch number', sub: 'Log in again to load it' }, reply: 'I don’t have a number for dispatch.' };
      }
      return {
        kind: 'answer',
        card: { tone: 'brand', icon: 'call', title: 'Calling dispatch', sub: formatPhone(ctx.dispatchPhone) },
        reply: 'Calling dispatch.',
        call: ctx.dispatchPhone,
      };
  }
}
