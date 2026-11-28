# Driver app (49x test task)

Mock mobile app for bus drivers: log in, see your assignments by day, open a job, and move it through
**Not started → On the way → Arrived at pickup → In progress → Completed**.
Expo (React Native) + TypeScript, plus a zero-dependency Node mock server.

> Status: logic, persistence, sync, and the "Rukh" visual design with motion and haptics are done.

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
- **Assignment list**: per day, the current job as a filled **hero card**, then the other open jobs as compact cards (each place shown once, under its own time), then a collapsed **✓ Completed (n)** fold. The fold opens in place; its cards show facts, not plan ("50 of 50 on board · on time"). It starts collapsed every day (state kept in memory per day). A job completed in this session stays the hero for 2.6 s with a green lap and "Done · on time", then folds away and the count bumps. When everything today is done, the day says "All of today's jobs are done ✓". Yesterday's completed jobs stay hidden (`groupByDay`, unchanged).
- **Assignment details**: pickup and drop-off time and place, duration, bus plate and seats, passengers, client, job type, dispatch notes, itinerary, call-dispatch button.
- **Live status**: one control that always shows the *next* step ("Slide · I'm on the way", …). Reversible steps are a slide; completing the trip is a hold. No single accidental tap changes a status.
- **Dispatcher changes**: the debug button changes the next open job on the server (scenario 1: pickup moved and delayed 15 min; scenario 2: more passengers and a bigger bus). A blocking bottom sheet covers whatever the driver is looking at, buzzes twice, and shows each change as ~~05:20~~ → **05:35**. It stays until the driver taps **Got it**, and status updates on that job are blocked until then. The acknowledgement goes through the offline queue, so it survives a restart even without signal.
- **Stop check-in**: once the trip is *In progress*, the itinerary becomes a timeline. The current stop pulses and has an inline **Check in** button; each passed stop shows "✓ on time" / "✓ 7 min late", and the header says whether the bus is on schedule. An overdue stop counts as late even before it is checked off.
- **Directions**: **Navigate to pickup** opens a small sheet that opens Google Maps, Apple Maps (iOS) or Waze through https universal links, so it works in Expo Go and falls back to the website when the app isn't installed. Coordinates are used when the job has them.
- **Dispatch / SOS**: a large **Call dispatch** button plus reports: *Running late*, *Stuck in traffic* and *Passenger issue* are one tap with a 5 s **Undo** toast (the report is sent when the toast expires, is replaced, or the app goes to the background); *Breakdown* is a hold and is sent at once, and the call button then turns yellow. Reports go through the offline queue and show "waiting for signal" or "sent ✓". The same report can't be sent twice within 2 minutes.
- **Offline**: a red *No signal* shade drops under the status bar after **two** failed syncs in a row (or at once when the driver does something while offline), with the queued count. When the queue has gone out it turns green ("Back online · 3 updates sent") and retracts. With the debug switch on, the shade therefore appears after the second sync attempt (up to ~15 s), or immediately on the next tap. The debug panel has a **Simulate offline** switch that makes every request fail as if there were no signal. Debug endpoints bypass it, so dispatch can still change a job while the driver is "offline".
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

**Every popup is a sheet from one host, not an RN Modal.** iOS can't present two native modals at
once, and the head-count sheet may be open when a dispatcher change arrives. The host keeps one
sheet at a time with priorities: the change pre-empts the head count, which is dismissed and does
not reopen by itself; a count taken for an older job version never starts the trip.

**State management: `useReducer` + Context, no library.** There are two contexts: auth and
assignments. The reducer is pure and tested in Node without React. For this size of app, Redux or
Zustand would add surface without adding clarity.

**Storage is per driver and versioned** (`driver-app/v1/<driverId>/…`). An unsynced update can
never be sent under another account, and a driver who logs out with pending updates gets them
back on the next login. Bumping the schema version ignores old data instead of crashing.

**Dependencies kept to Expo's own set**: `expo-router`, safe-area and screens (the router's
peers), `@react-native-async-storage/async-storage` because persistence across restarts is a
requirement, and the motion/haptics set listed under *Design & motion*. The mock server uses only Node built-ins. Tests use `node:test`, so no Jest config is needed.

## Design & motion

The visual layer follows the "Rukh" design system with a navy primary, `#001c4f` (`src/ui/theme.ts`). Its Night counterparts (`#1c6cff` brand, `#3d82ff` in progress) are derived from it by the Rukh rule: same hue, the lightest shade that still carries white text at 4.5:1.

**Themes.** *Day* (brand blue header, light panel) and *Night* (true black, cards outlined with a
hairline instead of a shadow). Auto follows the system; the footer of the list has an Auto / Day /
Night switch saved in AsyncStorage. A theme switch repaints at once: animated colours are driven by
numbers (`interpolateColor` over the current palette), never by tweening colour strings. The splash
screen stays up until the Onest fonts, the theme preference and the session are loaded. Where a
token pair would fail 4.5:1 (white on the bright Night danger/success/sky), the text uses the dark
`onWarn` ink instead.

**Layout.** A coloured header holds the status bar, a one-line sub and the title; the content panel
overlaps it by 30 px. The current job is a filled navy hero card with the trip on its border
(see *Hero card & route border*); other open jobs are compact white cards with the start and end
times as the big figures, each place once under its time, and small *TRANSFER* / yellow *CHANGED*
badges next to the plate.

**Slide or hold, never a tap.** Reversible status steps use `SlideToConfirm`: released before 85 %
it springs back and nothing happens. Irreversible or alarming actions (complete trip, breakdown
report) use `HoldToConfirm`: 1.2 s, draining at 3× when released early; when full it confirms with a haptic and ✓, and the action runs as the finger lifts. Both expose an `activate`
accessibility action, so screen-reader users confirm with a double-tap.

**Sheets and toasts.** `SheetHost` (mounted once in `_layout.tsx`) renders every popup as a bottom
sheet with a spring, scaling the screen behind to 0.94. Blocking sheets (dispatcher change, head
count) ignore swipe, backdrop and Android back; others close on a swipe past 30 % or a backdrop tap.
Toasts carry server notices and report confirmations with Undo. `grep -r "<Modal" src` is empty.

**Motion rules.** Reanimated on the UI thread, transform and opacity only (plus the specified colour
flashes). Every duration lives in `motion`. Only the live pulses loop (current stop, active status
dot). With Reduce Motion on, pulses and chevrons don't run, springs become timings and sheets fade;
functional animations (hold, snap-back, sheets) pass `ReduceMotion.Never` so a hold can't fire on
touch-down. Cards rise in on the first load only, never on refresh or polling.

**Haptics** (`src/ui/haptics.ts`, no-op on web):

| Event | Haptic |
| --- | --- |
| Slide confirmed | success notification |
| Hold press-in / complete | selection / success (breakdown: warning) |
| Stop check-in | light impact |
| Dispatcher change arrives | warning ×2, 400 ms apart, once per `id@version` |
| "Got it" | medium impact |
| Report toast, back online | light impact |

**New dependencies.** Earlier the app had no UI libraries at all. Motion and haptics are part of
what this task is graded on, and these are the Expo-recommended way to do them (all included in Expo Go):

| Package | Why |
| --- | --- |
| `react-native-reanimated` | UI-thread animation for sheets, slide, hold, pulses and diffs. |
| `react-native-worklets` | Reanimated 4's required peer (runs the worklets). |
| `react-native-gesture-handler` | Native pan and long-press for slide-to-confirm, hold-to-confirm and sheet swipe. |
| `expo-haptics` | Haptic feedback; replaces `Vibration`. |
| `expo-font` + `@expo-google-fonts/onest` | Onest 400–800 with full Cyrillic. |
| `expo-splash-screen` | Keeps the splash up until fonts and theme are loaded (no fallback-font or wrong-theme flash). |
| `react-native-svg` | Draws the hero's route border, checkpoints and bus (SVG is the only way to stroke a partial rounded-rect path). |
| `expo-system-ui` | Needed on Android for `userInterfaceStyle: automatic` (Auto theme follows the system) and sets the root background per theme. |

No UI kit, bottom-sheet or animation library beyond these: the sheet host, toast, slide and hold are
built here on Reanimated and Gesture Handler.

## Hero card & route border

The hero card shows the **next point**, not the whole job: its time in the largest type on screen,
its place once, then "Then {following point} · time" and one chip ("in 13 min", "10 min late",
"leaves 15:30", "Done · on time").

Its border is the trip as **one lap** (`src/domain/routeProgress.ts`, pure and unit-tested). The
departure leg takes the first 22 %, the pickup sits there, the stops are spaced by their planned
times, and the drop-off flag finishes near the top-left corner (a 6 % gap keeps it apart from the
start). The driven part is sky when on time, red when more than 2 min late and green when done; the
dashed part is still ahead; the next point pulses, and a point bursts green when checked in.

The bus follows the **clock** from the last point reached toward the next, but it **waits just before
any point the driver hasn't checked in at** (at most 93 % of the leg). The border therefore never
claims progress the driver hasn't confirmed: a bus parked before a stop is the cue to check in, and
the lap turning red says the plan has slipped. Positions are analytic (straights and quarter arcs),
so nothing is measured at runtime; the bus eases toward its target on the UI thread, and only while
the list is focused and the hero is on screen. With Reduce Motion it jumps to its target, and the
pulse and burst are off.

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
  ui/              theme + tokens, components, SheetHost (sheets, toasts), SlideToConfirm, HoldToConfirm,
                   ChangeAlert, BoardingDialog, DiffHighlight, OfflineShade, ItineraryTimeline, DispatchPanel, haptics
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

- Free-text reports and photos (e.g. of a breakdown). The one-tap codes cover the common cases.
- Real push notifications for dispatcher changes. Polling every 15 s stands in for them.
- Cancellation or reassignment of a job by dispatch (the "not found" state exists, but there's no dedicated UI).
- Token expiry or refresh beyond "401 → log out", i18n, and E2E tests on a device.
- DST: the rebase uses a fixed UTC offset per job, which is fine for the demo window.

## What I'd do next

1. Push notifications for dispatcher changes, with acknowledgement from the notification itself.
2. Replace polling with server-sent events or a websocket, and use ETags for cheap refreshes.
3. Maestro E2E flows (login → status → restart → still there).
