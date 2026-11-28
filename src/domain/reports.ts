import type { ReportCode } from './types';

export const REPORT_CODES: readonly ReportCode[] = ['delay_10', 'traffic', 'breakdown', 'passenger_issue'];

export const REPORT_LABEL: Record<ReportCode, string> = {
  delay_10: 'Running ~10 min late',
  traffic: 'Stuck in traffic',
  breakdown: 'Bus breakdown',
  passenger_issue: 'Passenger issue',
};

/** Same report again within this window is treated as an accidental double tap. */
export const REPORT_COOLDOWN_MS = 2 * 60_000;
