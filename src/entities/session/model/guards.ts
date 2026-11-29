import type { Session } from './types';

/** Runtime check for a session from the server or from disk (see the assignment guards for the rationale). Pure. */

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export function isSession(v: unknown): v is Session {
  return (
    isRec(v) &&
    isNonEmptyStr(v.token) &&
    isRec(v.driver) &&
    isNonEmptyStr(v.driver.id) &&
    isStr(v.driver.name) &&
    isRec(v.dispatch) &&
    isStr(v.dispatch.name) &&
    isStr(v.dispatch.phone)
  );
}
