import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractMinutes, normalise, parseCommand, type Command } from '../src/features/voice-control/model/parseCommand';
import { planCommand, voiceAvailable } from '../src/features/voice-control/model/voicePlan';
import type { Assignment } from '../src/entities/assignment/core';

const free = { awaitingConfirm: false };
const asking = { awaitingConfirm: true };

const TABLE: [string, Command, { awaitingConfirm: boolean }?][] = [
  // English
  ['I’ve arrived', { intent: 'checkin' }],
  ["I'm here", { intent: 'checkin' }],
  ['check in please', { intent: 'checkin' }],
  ['Running about 10 minutes late', { intent: 'late', minutes: 10 }],
  ['running fifteen minutes behind', { intent: 'late', minutes: 15 }],
  ['we are late', { intent: 'late' }],
  ['Stuck in traffic', { intent: 'traffic' }],
  ['traffic jam, maybe twenty minutes', { intent: 'traffic', minutes: 20 }],
  ['We have a passenger issue', { intent: 'passenger' }],
  ['The bus broke down', { intent: 'breakdown' }],
  ['Complete the trip', { intent: 'complete' }],
  ['end trip', { intent: 'complete' }],
  ['What’s next?', { intent: 'next' }],
  ['Call dispatch', { intent: 'call' }],
  ['Undo', { intent: 'undo' }],
  ['cancel that', { intent: 'undo' }],
  // Ukrainian
  ['я на місці', { intent: 'checkin' }],
  ['прибули на зупинку', { intent: 'checkin' }],
  ['запізнююсь хвилин на п’ятнадцять', { intent: 'late', minutes: 15 }],
  ['застрягли в заторі хвилин 20', { intent: 'traffic', minutes: 20 }],
  ['поломка двигуна', { intent: 'breakdown' }],
  ['автобус не заводиться', { intent: 'breakdown' }],
  ['проблема з пасажиром', { intent: 'passenger' }],
  ['що далі?', { intent: 'next' }],
  ['подзвони диспетчеру', { intent: 'call' }],
  ['скасуй', { intent: 'undo' }],
  // Ties: the dangerous intent wins
  ['Engine broke down, we’ll be late', { intent: 'breakdown' }],
  ['stuck because the engine is broken', { intent: 'breakdown' }],
  ['late because of traffic', { intent: 'traffic' }],
  // Confirmations only while awaiting
  ['yes', { intent: 'yes' }, asking],
  ['yes', { intent: 'none' }, free],
  ['Yeah, confirm', { intent: 'yes' }, asking],
  ['так', { intent: 'yes' }, asking],
  ['ні', { intent: 'no' }, asking],
  ['no', { intent: 'no' }, asking],
  ['скасуй', { intent: 'no' }, asking],
  // Never guess
  ['Hmm, blue elephant', { intent: 'none' }],
  ['', { intent: 'none' }],
  ['   ', { intent: 'none' }],
];

for (const [phrase, expected, ctx] of TABLE) {
  test(`parse ${JSON.stringify(phrase)}${ctx?.awaitingConfirm ? ' (awaiting yes/no)' : ''} → ${expected.intent}`, () => {
    assert.deepEqual(parseCommand(phrase, ctx ?? free), expected);
  });
}

test('Unicode boundaries: Cyrillic words match where ASCII \\b would never fire', () => {
  // Only the lookaround can match these: no other rule word appears in them.
  assert.equal(/\bзатор/.test('великий затор'), false, 'sanity: ASCII \\b fails on Cyrillic');
  assert.deepEqual(parseCommand('великий затор', free), { intent: 'traffic' });
  assert.deepEqual(parseCommand('пробка на мосту', free), { intent: 'traffic' });
  // ...and the left boundary still holds inside a Cyrillic word
  assert.deepEqual(parseCommand('підзатори', free), { intent: 'none' });
});

test('whole words need a right boundary too', () => {
  assert.deepEqual(parseCommand('nobody', asking), { intent: 'none' });
  assert.deepEqual(parseCommand('ніхто', asking), { intent: 'none' });
  assert.deepEqual(parseCommand('також', asking), { intent: 'none' });
  assert.deepEqual(parseCommand('давай', asking), { intent: 'none' });
  // "late" inside another word is not a delay
  assert.deepEqual(parseCommand('chocolate', free), { intent: 'none' });
});

test('minutes: digits, number words, longest first, no matches inside words', () => {
  assert.equal(extractMinutes(normalise('15 min')), 15);
  assert.equal(extractMinutes(normalise('хвилин 20')), 20);
  assert.equal(extractMinutes(normalise('fifteen')), 15);
  assert.equal(extractMinutes(normalise("п'ятнадцять")), 15);
  assert.equal(extractMinutes(normalise('п’ять хвилин')), 5);
  assert.equal(extractMinutes(normalise('often late')), undefined);
  assert.deepEqual(parseCommand('often late', free), { intent: 'late' });
});

// ---------------------------------------------------------------- planner

function trip(extra: Partial<Assignment> = {}): Assignment {
  return {
    id: 'a',
    driverId: 'drv-014',
    type: 'shuttle',
    client: 'Client',
    bus: { plate: 'ABC-123', seats: 49 },
    start: { time: '2026-12-02T15:30:00+01:00', place: 'Northfield Plant' },
    end: { time: '2026-12-02T16:20:00+01:00', place: 'Central Bus Station' },
    passengers: 42,
    itinerary: [
      { time: '15:30', stop: 'Northfield Plant', passedAt: '2026-12-02T14:31:00Z' },
      { time: '15:45', stop: 'Market Square' },
      { time: '16:02', stop: 'Oak Street' },
      { time: '16:20', stop: 'Central Bus Station' },
    ],
    status: 'in_progress',
    updatedAt: '2026-12-02T14:31:00Z',
    version: 1,
    acknowledgedVersion: 1,
    ...extra,
  } as Assignment;
}
const ctxFor = (a: Assignment) => ({ all: [a], nowMs: Date.parse('2026-12-02T14:40:00Z'), dispatchPhone: '+493012345678' });
const allPassed = (a: Assignment) => a.itinerary.map((s) => ({ ...s, passedAt: s.passedAt ?? '2026-12-02T15:00:00Z' }));

test('plan: check in acts on the next stop and names the one after', () => {
  const a = trip();
  const p = planCommand({ intent: 'checkin' }, a, ctxFor(a));
  assert.equal(p.kind, 'act');
  if (p.kind !== 'act') return;
  assert.deepEqual(p.effect, { type: 'checkin', index: 1 });
  assert.equal(p.card.title, 'Checked in · Market Square');
  assert.equal(p.card.sub, 'Next: Oak Street at 16:02');
});

test('plan: check in with no stop left answers with what is next, and does nothing', () => {
  const a = trip({ itinerary: allPassed(trip()) });
  const p = planCommand({ intent: 'checkin' }, a, ctxFor(a));
  assert.equal(p.kind, 'answer');
});

test('plan: complete before the drop-off is refused; after it, it asks first', () => {
  const a = trip();
  const early = planCommand({ intent: 'complete' }, a, ctxFor(a));
  assert.equal(early.kind, 'answer');
  if (early.kind === 'answer') assert.equal(early.reply, 'Not yet. Check in at the drop-off first.');
  const done = trip({ itinerary: allPassed(trip()) });
  assert.equal(planCommand({ intent: 'complete' }, done, ctxFor(done)).kind, 'confirm');
  // an unacknowledged dispatcher change blocks it, like the button
  const changed = trip({ itinerary: allPassed(trip()), version: 2 });
  assert.equal(planCommand({ intent: 'complete' }, changed, ctxFor(changed)).kind, 'answer');
});

test('plan: the complete prompt counts passengers in the right number', () => {
  const sub = (n: number) => {
    const a = trip({ itinerary: allPassed(trip()), passengers: n, boarded: undefined });
    const p = planCommand({ intent: 'complete' }, a, ctxFor(a));
    return p.kind === 'confirm' ? p.card.sub : null;
  };
  assert.equal(sub(1), '1 passenger · can’t be undone');
  assert.equal(sub(2), '2 passengers · can’t be undone');
  assert.equal(sub(0), '0 passengers · can’t be undone');
});

test('plan: breakdown always asks first; a report inside its cooldown is not sent twice', () => {
  const a = trip();
  assert.equal(planCommand({ intent: 'breakdown' }, a, ctxFor(a)).kind, 'confirm');
  const sent = trip({ reports: [{ id: 'r1', code: 'traffic', at: '2026-12-02T14:39:00Z' }] });
  assert.equal(planCommand({ intent: 'traffic' }, sent, ctxFor(sent)).kind, 'answer');
  assert.equal(planCommand({ intent: 'late', minutes: 15 }, sent, ctxFor(sent)).kind, 'act');
});

test('plan: spoken minutes are shown as heard, never claimed as sent', () => {
  const a = trip();
  const p = planCommand({ intent: 'late', minutes: 15 }, a, ctxFor(a));
  assert.equal(p.kind, 'act');
  if (p.kind !== 'act') return;
  assert.deepEqual(p.effect, { type: 'report', code: 'delay_10' });
  assert.match(p.card.title, /~15 min heard/);
  assert.doesNotMatch(p.reply, /15/);
});

test('plan: unknown input never acts; voice only while the trip is under way', () => {
  const a = trip();
  assert.equal(planCommand({ intent: 'none' }, a, ctxFor(a)).kind, 'none');
  assert.equal(voiceAvailable(trip({ status: 'not_started' })), false);
  assert.equal(voiceAvailable(trip({ status: 'on_the_way' })), true);
  assert.equal(voiceAvailable(trip({ status: 'completed' })), false);
  const before = trip({ status: 'on_the_way' });
  assert.equal(planCommand({ intent: 'checkin' }, before, ctxFor(before)).kind, 'answer');
});
