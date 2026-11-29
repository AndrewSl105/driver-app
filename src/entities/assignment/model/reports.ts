import { t } from '../i18n';
import type { DriverReport, ReportCode } from './types';

export const REPORT_CODES: readonly ReportCode[] = ['delay_10', 'traffic', 'breakdown', 'passenger_issue'];

export const REPORT_LABEL: Record<ReportCode, string> = {
  delay_10: t('report.delay_10'),
  traffic: t('report.traffic'),
  breakdown: t('report.breakdown'),
  passenger_issue: t('report.passenger_issue'),
};

/** Same report again within this window is treated as an accidental double tap. */
export const REPORT_COOLDOWN_MS = 2 * 60_000;

/** The report of this code still inside its cooldown, if any (a second send would be a duplicate). */
export function activeReport(reports: readonly DriverReport[] | undefined, code: ReportCode, nowMs: number): DriverReport | undefined {
  return (reports ?? []).find((r) => r.code === code && nowMs - Date.parse(r.at) < REPORT_COOLDOWN_MS);
}

/** A breakdown stays open until it's undone (or, later, resolved by dispatch). */
export function openBreakdown(reports: readonly DriverReport[] | undefined): DriverReport | undefined {
  return [...(reports ?? [])].reverse().find((r) => r.code === 'breakdown');
}
