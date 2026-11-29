import { t } from '../i18n';
import type { Assignment } from './types';

/**
 * Time handling.
 *
 * Assignment times carry the operator's UTC offset ("…T05:20:00+01:00"). We display and group by
 * that wall-clock time, not the phone's time zone: a driver needs "05:20 at Bay 4", the time
 * printed on the dispatch sheet, even if the phone is set to another zone.
 */

const DAY_MS = 86_400_000;
/** Keys into day.weekday / day.month in i18n/en.json, indexed like getUTCDay() / getUTCMonth(). */
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const;

export interface WallClock {
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  time: string;
  /** Minutes east of UTC */
  offsetMinutes: number;
}

const ISO_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseWallClock(iso: string): WallClock {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`Invalid ISO time: ${iso}`);
  return { date: m[1], time: m[2], offsetMinutes: parseOffset(m[3]) };
}

function parseOffset(offset: string): number {
  if (offset === 'Z') return 0;
  const sign = offset.startsWith('-') ? -1 : 1;
  const [h, m] = offset.slice(1).split(':').map(Number);
  return sign * (h * 60 + m);
}

export const toEpoch = (iso: string): number => Date.parse(iso);

/** Calendar date (YYYY-MM-DD) of an instant, seen from a fixed UTC offset. */
export function dateKeyAt(epochMs: number, offsetMinutes: number): string {
  return new Date(epochMs + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

/** Whole days between two YYYY-MM-DD keys (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

export function formatDayLabel(dateKey: string, todayKey: string): string {
  const diff = daysBetween(todayKey, dateKey);
  if (diff === 0) return t('day.today');
  if (diff === 1) return t('day.tomorrow');
  if (diff === -1) return t('day.yesterday');
  return formatDate(dateKey);
}

export function formatDate(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  return t('day.date', {
    weekday: t(`day.weekday.${WEEKDAYS[d.getUTCDay()]}`),
    day: d.getUTCDate(),
    month: t(`day.month.${MONTHS[d.getUTCMonth()]}`),
  });
}

export function durationMinutes(a: Pick<Assignment, 'start' | 'end'>): number {
  return Math.round((toEpoch(a.end.time) - toEpoch(a.start.time)) / 60_000);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t('duration.min', { m });
  return m === 0 ? t('duration.h', { h }) : t('duration.hMin', { h, m });
}

/** Days the job ends after the day it starts (1 for a trip that runs past midnight). */
export function endDayOffset(a: Pick<Assignment, 'start' | 'end'>): number {
  return daysBetween(parseWallClock(a.start.time).date, parseWallClock(a.end.time).date);
}

/** "in 35 min", "in 2 h 10 min", "started 5 min ago" */
export function formatRelativeStart(startIso: string, nowMs: number): string {
  const diffMin = Math.round((toEpoch(startIso) - nowMs) / 60_000);
  if (diffMin === 0) return t('relative.now');
  if (diffMin > 0) return t('relative.in', { duration: formatDuration(diffMin) });
  return t('relative.ago', { duration: formatDuration(-diffMin) });
}

export interface DaySection {
  /** YYYY-MM-DD in the operator's offset */
  dateKey: string;
  title: string;
  /** The operator's today. Use this, not the title: the title is display text. */
  isToday: boolean;
  data: Assignment[];
}

/** An empty "Today" section, for a day with nothing left on it. */
export const emptyTodaySection = (todayKey: string): DaySection => ({
  dateKey: todayKey,
  title: formatDayLabel(todayKey, todayKey),
  isToday: true,
  data: [],
});

/**
 * Groups assignments by the local day they START on (a 23:45→00:40 transfer belongs to the
 * evening it starts), ordered by start time. Past days are dropped unless a job from that day is
 * still open, so a trip that runs past midnight never disappears while the driver is on it.
 */
export function groupByDay(assignments: readonly Assignment[], nowMs: number): DaySection[] {
  const sections = new Map<string, Assignment[]>();
  let todayKey: string | null = null;

  const sorted = [...assignments].sort((a, b) => toEpoch(a.start.time) - toEpoch(b.start.time));
  for (const a of sorted) {
    const { date, offsetMinutes } = parseWallClock(a.start.time);
    const today = dateKeyAt(nowMs, offsetMinutes);
    todayKey ??= today;
    const isPastDay = daysBetween(today, date) < 0;
    if (isPastDay && a.status === 'completed') continue;
    const list = sections.get(date) ?? [];
    list.push(a);
    sections.set(date, list);
  }

  const base = todayKey ?? dateKeyAt(nowMs, 0);
  return [...sections.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateKey, data]) => ({ dateKey, title: formatDayLabel(dateKey, base), isToday: dateKey === base, data }));
}

/** The job the driver should focus on: the one underway, otherwise the next one not started. */
export function findCurrentJob(assignments: readonly Assignment[]): Assignment | undefined {
  const byStart = [...assignments].sort((a, b) => toEpoch(a.start.time) - toEpoch(b.start.time));
  return (
    byStart.find((a) => a.status !== 'not_started' && a.status !== 'completed') ??
    byStart.find((a) => a.status === 'not_started')
  );
}

/** "HH:mm" of an instant, seen from a fixed UTC offset (the job's, not the phone's). */
export function formatClockAt(iso: string, offsetMinutes: number): string {
  return new Date(toEpoch(iso) + offsetMinutes * 60_000).toISOString().slice(11, 16);
}

/**
 * Being early by more than this means the driver checked in long before the plan: a data or testing
 * artefact, not something to tell the driver. Such a delay is not shown at all ("192 min early").
 */
export const MAX_SHOWN_EARLY_MIN = 15;

/** A signed delay (+ = late) as it may be shown, or null when it's too early to be meaningful. */
export function shownDelayMinutes(deltaMinutes: number): number | null {
  return deltaMinutes < -MAX_SHOWN_EARLY_MIN ? null : deltaMinutes;
}

/** Minutes between the planned drop-off and the moment the driver completed the job (+ = late). */
export function completionDelayMinutes(a: Pick<Assignment, 'end' | 'statusHistory'>): number | null {
  const done = [...(a.statusHistory ?? [])].reverse().find((e) => e.status === 'completed');
  if (!done) return null;
  return shownDelayMinutes(Math.round((toEpoch(done.at) - toEpoch(a.end.time)) / 60_000));
}
