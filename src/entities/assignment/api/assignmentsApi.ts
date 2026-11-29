import { malformed, request } from '../../../shared/api/client';
import { isAssignment, parseAssignmentList } from '../model/guards';
import type { Assignment, AssignmentStatus, ReportCode } from '../model/types';

/** Every job update answers with the job as the server now has it. */
async function jobUpdate(token: string, id: string, action: string, body: unknown): Promise<{ assignment: Assignment }> {
  const data = await request<{ assignment?: unknown }>(`/assignments/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    body,
    token,
  });
  if (!isAssignment(data.assignment)) throw malformed();
  return { assignment: data.assignment };
}

export const assignmentsApi = {
  listAssignments: async (token: string): Promise<{ assignments: Assignment[] }> => {
    const data = await request<{ assignments?: unknown }>('/assignments', { token });
    try {
      return { assignments: parseAssignmentList(data.assignments) };
    } catch {
      throw malformed();
    }
  },

  updateStatus: (token: string, id: string, body: { from: AssignmentStatus; to: AssignmentStatus; at: string; boarded?: number }) =>
    jobUpdate(token, id, 'status', body),

  acknowledge: (token: string, id: string, version: number) => jobUpdate(token, id, 'ack', { version }),

  checkInStop: (token: string, id: string, index: number, at: string) => jobUpdate(token, id, 'stops', { index, at }),

  undoStop: (token: string, id: string, index: number, at: string) => jobUpdate(token, id, 'stops/undo', { index, at }),

  cancelReport: (token: string, id: string, reportId: string, at: string) => jobUpdate(token, id, 'reports/cancel', { reportId, at }),

  /** `reportId` makes the call idempotent: a retry of a report that already landed is not duplicated. */
  report: (token: string, id: string, body: { reportId: string; code: ReportCode; at: string }) => jobUpdate(token, id, 'reports', body),
};
