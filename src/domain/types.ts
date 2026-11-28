/** Wire + domain models. Times are ISO-8601 strings with the operator's UTC offset. */

export type AssignmentStatus =
  | 'not_started'
  | 'on_the_way'
  | 'arrived_at_pickup'
  | 'in_progress'
  | 'completed';

export type AssignmentType = 'shuttle' | 'transfer';

export interface Driver {
  id: string;
  name: string;
}

export interface DispatchContact {
  name: string;
  phone: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Endpoint {
  /** ISO-8601 with offset, e.g. 2026-12-02T05:20:00+01:00 */
  time: string;
  place: string;
  /** Optional coordinates: navigation uses them over the address text when present. */
  location?: GeoPoint;
}

export interface ItineraryStop {
  /** Local wall-clock time "HH:mm" */
  time: string;
  stop: string;
  /** When the driver checked this stop off (ISO-8601). Absent = not passed yet. */
  passedAt?: string;
  location?: GeoPoint;
}

export interface Bus {
  plate: string;
  seats: number;
}

/** A single field the dispatcher changed since the driver last acknowledged. */
export interface AssignmentChange {
  field: string;
  from: string;
  to: string;
}

/** One-tap problem reports a driver can send to dispatch. */
export type ReportCode = 'delay_10' | 'traffic' | 'breakdown' | 'passenger_issue';

export interface DriverReport {
  id: string;
  code: ReportCode;
  at: string;
}

export interface StatusEvent {
  status: AssignmentStatus;
  at: string;
}

export interface Assignment {
  id: string;
  driverId: string;
  type: AssignmentType;
  client: string;
  bus: Bus;
  start: Endpoint;
  end: Endpoint;
  passengers: number;
  itinerary: ItineraryStop[];
  status: AssignmentStatus;
  updatedAt: string;
  /** Incremented by dispatch on every change to the job. */
  version: number;
  /** Highest version the driver has confirmed seeing. */
  acknowledgedVersion: number;
  /** Diff for the latest unacknowledged version (empty once acknowledged). */
  changes: AssignmentChange[];
  statusHistory?: StatusEvent[];
  notes?: string;
  /** Passengers who actually boarded, confirmed by the driver on "Start trip". */
  boarded?: number;
  /** Problem reports the driver sent for this job. */
  reports?: DriverReport[];
}

export interface Session {
  token: string;
  driver: Driver;
  dispatch: DispatchContact;
}

/** A driver action that has been applied locally and is waiting to reach the server. */
export type PendingOp =
  | {
      opId: string;
      kind: 'status';
      assignmentId: string;
      from: AssignmentStatus;
      to: AssignmentStatus;
      at: string;
      /** Only on the move to in_progress: passengers who boarded. */
      boarded?: number;
    }
  | {
      opId: string;
      kind: 'ack';
      assignmentId: string;
      version: number;
      at: string;
    }
  | {
      opId: string;
      kind: 'stop';
      assignmentId: string;
      /** Index into `itinerary`. */
      index: number;
      at: string;
    }
  | {
      opId: string;
      kind: 'report';
      assignmentId: string;
      code: ReportCode;
      at: string;
    }
  | {
      /** Undo a check-in that already reached the server. */
      opId: string;
      kind: 'unstop';
      assignmentId: string;
      index: number;
      at: string;
    }
  | {
      /** Withdraw a report that already reached the server ("dispatch, ignore that"). */
      opId: string;
      kind: 'cancel_report';
      assignmentId: string;
      reportId: string;
      at: string;
    };
