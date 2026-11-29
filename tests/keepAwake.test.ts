import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shouldKeepAwake } from '../src/features/keep-awake/model/keepAwake';
import type { AssignmentStatus } from '../src/entities/assignment/core';

const STATUSES: (AssignmentStatus | null)[] = ['not_started', 'on_the_way', 'arrived_at_pickup', 'in_progress', 'completed', null];
const SCREENS = ['job', 'list', 'other'] as const;
const UNDERWAY = new Set<AssignmentStatus | null>(['on_the_way', 'arrived_at_pickup', 'in_progress']);

test('keep awake: every status × screen with the setting on and unlocked', () => {
  for (const screen of SCREENS) {
    for (const status of STATUSES) {
      const expected = screen !== 'other' && UNDERWAY.has(status);
      assert.equal(shouldKeepAwake({ screen, status, settingOn: true, locked: false }), expected, `${screen} × ${status}`);
    }
  }
});

test('keep awake: the setting off never keeps the screen on', () => {
  for (const screen of SCREENS) {
    for (const status of STATUSES) {
      assert.equal(shouldKeepAwake({ screen, status, settingOn: false, locked: false }), false, `${screen} × ${status}`);
    }
  }
});

test('keep awake: a locked app (Welcome back, session expired) never keeps the screen on', () => {
  for (const screen of SCREENS) {
    for (const status of STATUSES) {
      assert.equal(shouldKeepAwake({ screen, status, settingOn: true, locked: true }), false, `${screen} × ${status}`);
    }
  }
});
