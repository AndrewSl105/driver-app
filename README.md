# Driver app (49x test task)

Mock mobile app for bus drivers: log in, see your assignments by day, open a job, and move it through
**Not started → On the way → Arrived at pickup → In progress → Completed**.
Expo (React Native) + TypeScript, plus a zero-dependency Node mock server.

> Status: **core MVP**. Logic, persistence and sync are done. Visual design and motion come in the next pass.

## Run it

Requires Node 20+.

```bash
npm install
npm run server        # mock API on :4000 (keep it running)
npm run web           # in a 2nd terminal; or `npm start` and scan the QR with Expo Go
```

Demo login: `driver@49x.test` **or** `+49 151 12345678`, password `shuttle123`.
A second account (`other@49x.test`) shows that drivers only see their own jobs.

| Command | What it does |
| --- | --- |
| `npm run server:reset` | Re-seed data and move the schedule to **today** |
| `npm run server:flaky` | 800 ms latency, 40% dropped requests: try the offline queue |
| `npm test` | Unit tests (status machine, day grouping, midnight cases, outbox, stop delays, directions) |
| `npm run typecheck` | Strict TypeScript, app + tests |
| `npm run lint` | ESLint (`eslint-config-expo`) |

The API URL is detected automatically (web/iOS sim → `localhost`, Android emulator → `10.0.2.2`,
phone with Expo Go → the Metro host's LAN IP). Override with `EXPO_PUBLIC_API_URL`.

## What's in it

- **Login** with phone or email + password (client-side format check, server-side mock check). The session persists.
- **My assignments**: grouped by day (Today / Tomorrow / weekday), ordered by start time. The current job is highlighted, with "starts in 35 min" or "due 10 min ago". Pull to refresh, empty state, sync status line.
- **Assignment details**: pickup and drop-off time and place, duration, bus plate and seats, passengers, client, job type, dispatch notes, itinerary, call-dispatch button.
- **Live status**: one large button that always shows the *next* step ("I'm on the way", "Arrived at pickup", …). One tap per update.
- **Dispatcher changes**: the debug button changes the next open job on the server (scenario 1: pickup moved and delayed 15 min; scenario 2: more passengers and a bigger bus). A full-screen alert covers whatever the driver is looking at, buzzes the phone, and shows each change as ~~05:20~~ → **05:35**. It stays until the driver taps **Got it**, and status updates on that job are blocked until then. The acknowledgement goes through the offline queue, so it survives a restart even without signal.
- **Stop check-in**: once the trip is *In progress*, the itinerary becomes a timeline. The next stop has a big **Passed this stop** button, each passed stop shows its time and "+7 min late" / "On time", and a strip on top says whether the bus is on schedule. An overdue stop counts as late even before it is checked off.
- **Directions in one tap**: next to the pickup (before the trip), the next stop and the drop-off (during the trip). It opens Google Maps, Apple Maps (iOS) or Waze through https universal links, so it works in Expo Go and falls back to the website when the app isn't installed. Coordinates are used when the job has them.
- **Dispatch / SOS**: a large **Call dispatch** button plus one-tap reports (*Running ~10 min late*, *Stuck in traffic*, *Bus breakdown*, *Passenger issue*). Reports go through the offline queue and show "waiting for signal" or "sent ✓". The same report can't be sent twice within 2 minutes.
- **Offline**: a red *No connection* strip on both screens says the updates are saved on the phone and will be sent later. The debug panel has a **Simulate offline** switch that makes every request fail as if there were no signal. Debug endpoints bypass it, so dispatch can still change a job while the driver is "offline".
- **Head count**: **Start trip** opens a counter that defaults to the expected number (one tap in the common case), with large ± buttons. The job then shows "40 of 42 boarded · 2 missing".

## Data model changes (vs. the brief)

Starting from the brief's shape, every assignment gains:

| Field | Why |
| --- | --- |
| `driverId` | The server filters jobs per logged-in driver. |
| `version` / `acknowledgedVersion` | Dispatch bumps `version` on every change. The driver has seen a change when `acknowledgedVersion == version`. This makes acknowledgement a number that survives restarts and syncs, not a UI flag. |
| `changes[]` | `{ field, from, to }` diff for the unacknowledged version, so the app can show exactly what changed. |
| `statusHistory[]` | Timestamp of every transition (audit trail, future "on the way since 05:02"). |
| `notes?` | Free text from dispatch (tour leader name, flight number). |
| `boarded?` | Passengers who actually boarded, sent with the move to *In progress*. |
| `itinerary[].passedAt?` | When the driver checked the stop off. Stored on the stop, so a dispatcher change that shifts stop times keeps it. |
| `reports[]` | `{ id, code, at }` one-tap problem reports. `id` is the client op id, so a retried report is never duplicated. |
| `start/end/itinerary[].location?` | `{ lat, lng }` for directions. The seed uses made-up points in Berlin. |
| `type: "transfer"` | Second job type for tour-group coach transfers, next to `"shuttle"`. |

The login response also returns `dispatch: { name, phone }` for the call button.

**Dates.** The seed is written for 2 December as in the brief. On reset the server shifts every date
so that day becomes *today*, so the demo always has a "Today" section. `--no-rebase` keeps the dates as written.

## Key decisions and trade-offs

**Local-first status updates (outbox).** A tap applies at once and is written to disk as a pending
operation. The server state and the outbox are stored separately, and the UI shows the server
state with the outbox replayed on top (`applyOutbox`). Ops are sent in order. A network failure
leaves them queued and retries every 15 s and when the app comes to the foreground. A server
rejection (e.g. 409, the job changed elsewhere) drops that op plus any later ops for the same job,
and shows a notice. Problem reports are the exception: they don't depend on job state, so a
rejected status update never takes a queued "breakdown" report down with it. Drivers lose signal in depots and tunnels, so "tap and trust it" mattered more
to me than any other piece of the core.

**Idempotent, guarded server.** A status request carries `from` and `to`. A retry that already
landed returns 200, and a skip or step backwards returns 409. Retrying is therefore always safe.

**Wall-clock time from the data, not the device.** Times are shown and grouped by the offset in
the ISO string. A driver needs "05:20 at Bay 4" as on the dispatch sheet, even if the phone's time
zone is different.

**Midnight.** A job belongs to the day it *starts*. A 22:45 → 00:40 transfer stays under "Today"
with a `+1` on the end time. A 00:15 job is "Tomorrow". After midnight, yesterday's *unfinished*
job stays on the list until it's completed, so a driver never loses the trip they're on.

**Safety rules in the domain, not the UI.** These are in `advanceBlockedReason`, unit-tested:
- Status can only move one step forward.
- An unacknowledged dispatch change blocks status updates on that job.
- A second job can't be started while another is underway.
- Stops are checked off in order, only while the trip is in progress.

`advanceStatus` checks these rules again itself, not only the UI: a dispatcher change can arrive
through polling while the head-count dialog is open. The server enforces them too.

**The change alert is an overlay, not a `<Modal>`.** iOS can't present two modals at once, and the
head-count dialog (a real modal) may be open when a change arrives. That dialog closes itself when
the job's version changes and doesn't reopen after the change is confirmed.

**State management: `useReducer` + Context, no library.** There are two contexts: auth and
assignments. The reducer is pure and tested in Node without React. For this size of app, Redux or
Zustand would add surface without adding clarity.

**Storage is per driver and versioned** (`driver-app/v1/<driverId>/…`). An unsynced update can
never be sent under another account, and a driver who logs out with pending updates gets them
back on the next login. Bumping the schema version ignores old data instead of crashing.

**Dependencies kept to Expo's own set**: `expo-router`, safe-area and screens (the router's
peers), plus `@react-native-async-storage/async-storage` because persistence across restarts is a
requirement. The mock server uses only Node built-ins. Tests use `node:test`, so no Jest config is needed.

## Project structure

```
server/
  index.mjs        mock API (node:http), persists to server/data/db.json
  seed.json        sample data, extended from the brief
src/
  app/             screens (Expo Router): login, index (list), assignment/[id]
  domain/          pure TS: types, status machine, schedule/time, itinerary, navigation, reports, login validation
  state/           AuthContext, AssignmentsContext (sync engine), assignmentsReducer (pure)
  data/            api client (typed errors), storage, config
  ui/              theme tokens, components, ChangeAlert, BoardingDialog, ItineraryTimeline, DispatchPanel
tests/             unit tests for domain + reducer
```

## Mock API

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/login` | `{ identifier, password }` → `{ token, driver, dispatch }` |
| GET | `/assignments` | jobs for the token's driver |
| POST | `/assignments/:id/status` | `{ from, to, at, boarded? }`, idempotent, 409 on an invalid transition or an unacknowledged change |
| POST | `/assignments/:id/ack` | `{ version }` |
| POST | `/assignments/:id/stops` | `{ index, at }`, in order and only while in progress; a retry returns 200 |
| POST | `/assignments/:id/reports` | `{ reportId, code, at }`, idempotent by `reportId` |
| POST | `/debug/dispatcher-change` | changes the driver's next open job |
| POST | `/debug/reset` | re-seed |

## Left out (for now)

- Visual design pass, motion, dark mode. Haptics are limited to the vibration on a dispatcher change.
- Free-text reports and photos (e.g. of a breakdown). The one-tap codes cover the common cases.
- Undo for a mistaken tap (planned: a 5 s "Undo" snackbar before the op is sent).
- Real push notifications for dispatcher changes. Polling every 15 s stands in for them.
- Cancellation or reassignment of a job by dispatch (the "not found" state exists, but there's no dedicated UI).
- Token expiry or refresh beyond "401 → log out", i18n, and E2E tests on a device.
- DST: the rebase uses a fixed UTC offset per job, which is fine for the demo window.

## What I'd do next

1. Design pass: a strong visual identity built for glanceability at 5 a.m. (dark by default, large tabular time figures).
2. Slide-to-confirm for status changes, plus haptics, to prevent accidental taps in a moving vehicle.
3. Push notifications for dispatcher changes, with acknowledgement from the notification itself.
4. Replace polling with server-sent events or a websocket, and use ETags for cheap refreshes.
5. Maestro E2E flows (login → status → restart → still there).
