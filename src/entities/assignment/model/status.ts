import { t } from '../i18n';
import type { Assignment, AssignmentStatus } from './types';

/** The only allowed order. A driver can move one step forward at a time. */
export const STATUS_FLOW: readonly AssignmentStatus[] = [
  'not_started',
  'on_the_way',
  'arrived_at_pickup',
  'in_progress',
  'completed',
];

export const STATUS_LABEL: Record<AssignmentStatus, string> = {
  not_started: t('status.not_started'),
  on_the_way: t('status.on_the_way'),
  arrived_at_pickup: t('status.arrived_at_pickup'),
  in_progress: t('status.in_progress'),
  completed: t('status.completed'),
};

/** Label for the single primary button that moves the job to the next step. */
export const NEXT_ACTION_LABEL: Record<AssignmentStatus, string | null> = {
  not_started: t('nextAction.not_started'),
  on_the_way: t('nextAction.on_the_way'),
  arrived_at_pickup: t('nextAction.arrived_at_pickup'),
  in_progress: t('nextAction.in_progress'),
  completed: null,
};

export function statusIndex(status: AssignmentStatus): number {
  return STATUS_FLOW.indexOf(status);
}

export function nextStatus(status: AssignmentStatus): AssignmentStatus | null {
  const i = statusIndex(status);
  return i >= 0 && i < STATUS_FLOW.length - 1 ? STATUS_FLOW[i + 1] : null;
}

export function canTransition(from: AssignmentStatus, to: AssignmentStatus): boolean {
  return nextStatus(from) === to;
}

export function hasUnacknowledgedChange(a: Pick<Assignment, 'version' | 'acknowledgedVersion'>): boolean {
  return a.version > a.acknowledgedVersion;
}

export type AdvanceBlock = 'completed' | 'needs_ack' | 'other_job_active';

/**
 * Why the driver may not advance this job right now (null = allowed).
 * A driver drives one bus at a time, so a second job can't be started while another is underway,
 * and a job with an unseen dispatcher change must be acknowledged first.
 */
export function advanceBlockedReason(a: Assignment, all: readonly Assignment[]): AdvanceBlock | null {
  if (a.status === 'completed') return 'completed';
  if (hasUnacknowledgedChange(a)) return 'needs_ack';
  if (a.status === 'not_started') {
    const active = all.some((o) => o.id !== a.id && o.status !== 'not_started' && o.status !== 'completed');
    if (active) return 'other_job_active';
  }
  return null;
}
