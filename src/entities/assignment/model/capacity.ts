import type { Assignment } from './types';

/**
 * The bus load, as the job screen's Vehicle card shows it: a headline, a sub line, a gauge and,
 * when the bus is too small, a warning. Before boarding it compares expected passengers with seats;
 * once the driver has counted (`boarded`), it compares the boarded count, over the expected one.
 */
export interface Capacity {
  state: 'normal' | 'full' | 'over' | 'boarded';
  /** Bold number of the headline: "42" or, after boarding, "40". */
  value: string;
  /** Rest of the headline: "passengers" or "of 42 boarded". */
  unit: string;
  /** Muted line under it: "of 49 seats" or "49 seats". */
  sub: string;
  /** Gauge segments, 0..1 of the seats. `boarded` is null before boarding. */
  expectedFraction: number;
  boardedFraction: number | null;
  /** How many people don't fit (0 when they do). */
  overBy: number;
  /** "6 over capacity · call dispatch", or null. */
  warning: string | null;
  accessibilityLabel: string;
}

const fraction = (n: number, seats: number): number => (seats > 0 ? Math.min(1, Math.max(0, n / seats)) : n > 0 ? 1 : 0);
const people = (n: number) => (n === 1 ? 'passenger' : 'passengers');
const seatsText = (n: number) => `${n} ${n === 1 ? 'seat' : 'seats'}`;

export function capacity(a: Pick<Assignment, 'passengers' | 'boarded' | 'bus'>): Capacity {
  const seats = a.bus.seats;
  const expected = a.passengers;
  const boarded = a.boarded;
  const load = boarded ?? expected;
  const overBy = Math.max(0, load - seats);
  const warning = overBy > 0 ? `${overBy} over capacity · call dispatch` : null;
  const warn = warning ? `, ${overBy} over capacity, call dispatch` : '';

  if (boarded !== undefined) {
    return {
      state: overBy > 0 ? 'over' : 'boarded',
      value: String(boarded),
      unit: `of ${expected} boarded`,
      sub: seatsText(seats),
      expectedFraction: fraction(expected, seats),
      boardedFraction: fraction(boarded, seats),
      overBy,
      warning,
      accessibilityLabel: `${boarded} of ${expected} ${people(expected)} boarded, ${seatsText(seats)}${warn}`,
    };
  }
  return {
    state: overBy > 0 ? 'over' : expected === seats ? 'full' : 'normal',
    value: String(expected),
    unit: people(expected),
    sub: `of ${seatsText(seats)}`,
    expectedFraction: fraction(expected, seats),
    boardedFraction: null,
    overBy,
    warning,
    accessibilityLabel: `${expected} ${people(expected)}, ${seatsText(seats)}${warn}`,
  };
}

/** A plate read out character by character: "ABC-123" → "A B C 1 2 3". */
export function plateForSpeech(plate: string): string {
  return [...plate.replace(/[^\p{L}\p{N}]/gu, '')].join(' ');
}
