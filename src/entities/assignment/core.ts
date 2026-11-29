/**
 * Platform-free public API of this slice: types and business rules, no React or React Native.
 * Pure code and the node tests import from here; UI code imports from ./index, which re-exports it.
 */
export { applyOutbox, dropFrom, pendingCountFor, shouldShowOfflineShade } from './model/outbox';
export {
  applySyncEvent,
  EMPTY_CACHE,
  hasCache,
  initialNotices,
  initialOutboxState,
  initialSyncModel,
  type OutboxState,
  type RemovedJob,
  type ServerCache,
  type SyncEvent,
  type SyncModel,
  type SyncNotices,
} from './model/sync';
export { capacity, plateForSpeech } from './model/capacity';
export { CONNECTION_LABEL, connectionA11yLabel, connectionDetail, connectionState, type ConnectionState, formatSyncTime, LIVE_WINDOW_MS, SYNC_INTERVAL_MS } from './model/connection';
export { flushOutbox } from './model/flushOutbox';
export { isAssignment, isPendingOp, parseAssignmentList, parseSnapshot } from './model/guards';
export { canCheckIn, formatPunctuality, nextStopIndex, plannedStopTimes, punctuality, scheduleStatus, stopDelayMinutes } from './model/itinerary';
export { formatDurationCompact, splitPlace } from './model/place';
export { activeReport, openBreakdown, REPORT_LABEL } from './model/reports';
export { buildRoute, ROUTE_STOPS_VISIBLE, type RoutePlan, type RoutePoint } from './model/route';
export { checkpoints, lapLength, perimeter, PICKUP_FRACTION, pointAt, routeProgress, tripPunctuality, WAIT_BEFORE } from './model/routeProgress';
export { completionDelayMinutes, dateKeyAt, emptyTodaySection, endDayOffset, findCurrentJob, formatClockAt, formatDate, formatDuration, formatRelativeStart, groupByDay, parseWallClock, shownDelayMinutes, toEpoch } from './model/schedule';
export { daySummary, daySummaryLine, type DaySummary, jobPhrase } from './model/summary';
export { advanceBlockedReason, canTransition, hasUnacknowledgedChange, NEXT_ACTION_LABEL, nextStatus, STATUS_FLOW, STATUS_LABEL } from './model/status';
export { type Assignment, type AssignmentChange, type AssignmentStatus, type GeoPoint, type PendingOp, type ReportCode } from './model/types';
