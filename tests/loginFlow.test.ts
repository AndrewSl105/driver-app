import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialLoginState, MAX_FACE_ID_ATTEMPTS, nextLoginStep, type LoginState } from '../src/features/auth/model/loginFlow';

const scanning: LoginState = { step: 'scanning', failures: 0 };

test('first password login offers Face ID; an account already asked goes straight in', () => {
  assert.deepEqual(nextLoginStep(initialLoginState(), { type: 'password_ok', alreadyOffered: false }).step, 'offer');
  assert.deepEqual(nextLoginStep(initialLoginState(), { type: 'password_ok', alreadyOffered: true }).step, 'signedIn');
});

test('"Not now" and "Use Face ID" both sign in from the offer', () => {
  const offer: LoginState = { step: 'offer', failures: 0 };
  assert.equal(nextLoginStep(offer, { type: 'not_now' }).step, 'signedIn');
  assert.equal(nextLoginStep(offer, { type: 'enable' }).step, 'signedIn');
  // "Not now" means nothing outside the offer
  assert.deepEqual(nextLoginStep(scanning, { type: 'not_now' }), scanning);
});

test('lock → welcome → scan → success signs in and resets failures', () => {
  let s = nextLoginStep({ step: 'signedIn', failures: 0 }, { type: 'lock' });
  assert.equal(s.step, 'welcome');
  s = nextLoginStep(s, { type: 'scan' });
  assert.deepEqual(s, scanning);
  assert.deepEqual(nextLoginStep(s, { type: 'success' }), { step: 'signedIn', failures: 0 });
});

test('a first failure stays in the scan with retry available', () => {
  const s = nextLoginStep(scanning, { type: 'fail' });
  assert.deepEqual(s, { step: 'scanning', failures: 1 });
  assert.deepEqual(nextLoginStep(s, { type: 'retry' }), { step: 'scanning', failures: 1 });
  // a retry that then succeeds
  assert.equal(nextLoginStep(s, { type: 'success' }).step, 'signedIn');
});

test('the second failure locks out and falls back to the password', () => {
  assert.equal(MAX_FACE_ID_ATTEMPTS, 2);
  const s = nextLoginStep(nextLoginStep(scanning, { type: 'fail' }), { type: 'fail' });
  assert.deepEqual(s, { step: 'password', failures: 2, lockedOut: true });
  // no retry after lockout
  assert.deepEqual(nextLoginStep(s, { type: 'retry' }), s);
});

test('cancel returns to the welcome screen', () => {
  assert.deepEqual(nextLoginStep(scanning, { type: 'cancel' }), { step: 'welcome', failures: 0 });
});

test('"Use password" from the scan or the welcome screen opens the password form', () => {
  const failed = nextLoginStep(scanning, { type: 'fail' });
  assert.equal(nextLoginStep(failed, { type: 'use_password' }).step, 'password');
  assert.equal(nextLoginStep({ step: 'welcome', failures: 0 }, { type: 'use_password' }).step, 'password');
  assert.equal(nextLoginStep(failed, { type: 'use_password' }).lockedOut, undefined);
});

test('a new scan from welcome starts the failure count over', () => {
  assert.deepEqual(nextLoginStep({ step: 'welcome', failures: 1 }, { type: 'scan' }), scanning);
});

test('switch account always goes to a clean password form', () => {
  assert.deepEqual(nextLoginStep({ step: 'welcome', failures: 1 }, { type: 'switch_account' }), { step: 'password', failures: 0 });
});
