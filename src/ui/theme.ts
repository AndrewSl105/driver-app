import type { AssignmentStatus } from '../domain/types';

/** Placeholder tokens. The visual design pass replaces these, screens only read from here. */
export const colors = {
  bg: '#F4F4F1',
  surface: '#FFFFFF',
  text: '#111111',
  textMuted: '#5E5E5A',
  border: '#DDDDD8',
  primary: '#111111',
  onPrimary: '#FFFFFF',
  warning: '#FFD23F',
  onWarning: '#111111',
  danger: '#C62828',
  ok: '#2E7D32',
};

export const statusColor: Record<AssignmentStatus, string> = {
  not_started: '#8A8A85',
  on_the_way: '#1565C0',
  arrived_at_pickup: '#6A1B9A',
  in_progress: '#EF6C00',
  completed: '#2E7D32',
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 6, md: 12 };

/** Drivers tap with gloves, in a moving vehicle: generous minimums. */
export const tapTarget = { min: 56, primary: 72 };

export const font = {
  caption: 13,
  body: 16,
  title: 20,
  time: 28,
  hero: 34,
};
