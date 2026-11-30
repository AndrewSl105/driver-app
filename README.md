<div align="center">

# 🚌 Driver app

**Assignments, live status and dispatcher changes for bus drivers, in one hand, on the road.**

![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native 0.88](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Expo Router](https://img.shields.io/badge/Expo%20Router-file--based-4630EB)
![TanStack Query](https://img.shields.io/badge/TanStack%20Query-v5-FF4154?logo=reactquery&logoColor=white)
![Platforms](https://img.shields.io/badge/iOS%20·%20Android%20·%20Web-Expo%20Go-555)

[Brief](#-the-brief) · [Quick start](#-quick-start) · [Highlights](#-product-highlights) · [Features](#-screens--features) · [Under the hood](#-under-the-hood) · [Roadmap](#%EF%B8%8F-what-could-be-added-next) · [🎨 Style guide](https://andrewsl105.github.io/driver-app/) · [📱 Try the app](https://andrewsl105.github.io/driver-app/app/)

</div>

---

<div align="center">

[![Try the app in your browser](https://img.shields.io/badge/Try_the_app-in_your_browser-D7263D?style=for-the-badge&logo=googlechrome&logoColor=white)](https://andrewsl105.github.io/driver-app/app/)
&nbsp;
[![Style guide](https://img.shields.io/badge/Style_guide-Rukh_design_system-001C4F?style=for-the-badge&logo=materialdesign&logoColor=white)](https://andrewsl105.github.io/driver-app/)

</div>

> [!IMPORTANT]
> ❗ **Try the app now, no install:** [**andrewsl105.github.io/driver-app/app**](https://andrewsl105.github.io/driver-app/app/).
> The whole app runs in the browser (best at phone width); **Use demo account** on the login screen signs you in with one tap.
>
> ❗ **Style guide:** [**andrewsl105.github.io/driver-app**](https://andrewsl105.github.io/driver-app/): colour, type, motion,
> working components and screenshots of the "Rukh" design system.
>
> ❗ **Best experience:** run it natively on an iPhone with Expo Go, see [Quick start](#-quick-start).

## 📋 The brief

The client is a bus operator running **employee shuttles** and **coach transfers for tour groups**.

| | Before | With this app |
| --- | --- | --- |
| 🗂️ Assigning | Dispatchers fill in spreadsheets | Dispatch publishes jobs to the driver's phone |
| 📞 Changes | Reach drivers by phone or email | Arrive in the app as a diff the driver must acknowledge |
| 📍 Progress | Driver calls in | Driver reports status from the app, even offline |

**One assignment = one job:** one bus, one driver, a start time and a start place.

Required: **Login**, **My assignments**, **Assignment details**, **Live status**, plus any other functions that are relevant. Every job moves through:

```mermaid
stateDiagram-v2
  direction LR
  state "Not started" as NS
  state "On the way" as OW
  state "Arrived at pickup" as AR
  state "In progress" as IP
  state "Completed" as CO
  [*] --> NS
  NS --> OW: slide
  OW --> AR: slide
  AR --> IP: slide + head count
  IP --> CO: hold 1.2 s (after last stop)
  CO --> [*]
```

Built with Expo (React Native) + TypeScript, plus a zero-dependency Node mock server.

> [!NOTE]
> Status: logic, persistence, sync, and the "Rukh" visual design with motion and haptics are done.

## 🚀 Quick start

Requires **Node 20+**. One command starts the mock API and Metro together, in one terminal;
**Ctrl+C** stops both.

```bash
npm install
npm run dev           # mock API on :4000 + Metro, with the QR code
```

> [!IMPORTANT]
> 📱 **For the native experience, open it on your iPhone.** Install **Expo Go** (latest, SDK 58) from the App Store,
> put the phone on the same Wi-Fi as this computer and scan the QR code from `npm run dev` with the Camera app.
> The app then runs natively: real haptics, gestures, keep-awake and native navigation. It finds the mock API on
> this computer by itself (the Metro host's LAN address).
>
> Guest or office Wi-Fi where devices can't see each other? Use `npm run dev:tunnel`: the API rides the same
> tunnel through Metro's `/mock-api` proxy.

| To run it | Command |
| --- | --- |
| On a phone with Expo Go (**recommended**) | `npm run dev`, then scan the QR code |
| In the browser on this computer | `npm run dev:web` |
| On a phone, on a network that blocks devices from each other | `npm run dev:tunnel` |
| In an iOS simulator / Android emulator | `npm run dev`, then press `i` / `a` |

Metro keeps the terminal, so its shortcuts work as usual (`r` reload, `w` web, `j` debugger, `?` all);
the mock API's lines are prefixed with `[api]`. `scripts/dev.mjs` explains why it isn't `concurrently`:
Expo only prints the QR code and takes key presses when it owns a real terminal.

> [!TIP]
> **Nothing to install at all?** The [web demo](https://andrewsl105.github.io/driver-app/app/) needs no server: the mock
> API runs inside the page and keeps its data in your browser, so your changes stay yours. **Reset mock data**
> in the debug panel starts over.

> [!TIP]
> **Demo login:** `driver@49x.test` **or** `+49 151 12345678`, password `shuttle123`.
> A second account (`other@49x.test`) shows that drivers only see their own jobs.
> On the login screen, **Use demo account** fills both fields.

<details>
<summary><b>🧰 All commands</b></summary>

| Command | What it does |
| --- | --- |
| `npm run dev` / `dev:web` / `dev:tunnel` | Mock API + Metro in one terminal (extra flags go to `expo start`, e.g. `npm run dev -- --clear`) |
| `npm run server` | Only the mock API on :4000 (when Metro runs elsewhere) |
| `npm run server:reset` | Re-seed data so the first job starts in about **20 minutes** |
| `npm run server:flaky` | 800 ms latency, 40% dropped requests: try the offline queue |
| `npm test` | Unit tests (status machine, day grouping, midnight cases, outbox, stop delays, directions) |
| `npm run typecheck` | Strict TypeScript, app + tests |
| `npm run lint` | ESLint (`eslint-config-expo`) |
| `npm run lint:layers` | Feature-Sliced Design import rules (`scripts/check-layers.mjs`) |
| `npm run check` | typecheck + lint + layers + tests |
| `npm run export:demo` | The GitHub Pages web demo into `dist/app` (no server; the mock API runs in the browser) |

</details>

<details>
<summary><b>🌐 API URL &amp; upgrading an old build</b></summary>

The API URL is detected automatically (web/iOS sim → `localhost`, Android emulator → `10.0.2.2`,
phone with Expo Go → the Metro host's LAN IP). Override with `EXPO_PUBLIC_API_URL`.

Updating from an older build with a saved session? Log out and sign in once, so the app records the
account it needs for the Face ID offer and the "Welcome back" screen.

</details>

## ✨ Product highlights

| | Principle | In practice |
| :---: | --- | --- |
| 🎯 | **One primary action per screen** | The control always names the next step: "Slide · I'm on the way". |
| 👆 | **Slide for reversible, hold for irreversible** | Complete trip and breakdown need a hold or a full slide, so nothing important happens on an accidental tap. |
| 📣 | **Dispatcher changes are loud, once** | A blocking bottom sheet with an animated ~~old~~ → **new** diff and a double haptic, then quiet. |
| 📶 | **Offline is a normal state** | A shade says "saved on this phone · N updates waiting"; a **Live / Syncing / Offline** pill replaces timestamps. |
| ✅ | **Completed jobs fold away** | The finished hero hands over to the "Completed" fold, which shows facts (boarded, punctuality) rather than the plan. |
| 🆘 | **Need help? panel** | One-tap reports with icons and a delivery status (Sending → Delivered → Seen) plus Undo; a breakdown slider turns **Call dispatch** urgent. |
| 🎙️ | **Voice is a shortcut, not a replacement** | Reversible commands act with Undo; irreversible ones ask yes/no first; unclear input never acts. |
| 🔐 | **Simulated Face ID with password fallback** | Works the same in Expo Go, on iOS, Android and the web. |
| 🛣️ | **Built for real driving** | Large tap targets (56–72 px), haptics on every confirmed action, tabular figures, Reduce Motion respected. |

## 🛠️ Technical highlights

| | What | Why it matters |
| :---: | --- | --- |
| ⚛️ | **Expo + TypeScript (strict) + Expo Router** | TS is my main stack; file-based routes, one codebase for iOS, Android and web. |
| 🧾 | **Dispatcher changes as versioned diffs** | `version`, `acknowledgedVersion` and `changes[]` make the acknowledgement durable data, not UI state. |
| 🕰️ | **Time handled correctly** | Wall-clock times in the operator's offset, independent of the phone's time zone. Jobs grouped by start day, `+1` on trips past midnight, yesterday's unfinished trip stays visible, and a sanity guard catches rollover errors. |
| 🧯 | **One error model (`classify` → `userMessage`)** | Every surface uses the same driver-friendly copy, with backoff retries. |
| 🗣️ | **Voice command parser** | Real, bilingual (EN / UK), with minute extraction and Unicode-safe word boundaries; table-tested. |
| 🎞️ | **Animations on the UI thread** | Reanimated + Gesture Handler. The route border uses analytic geometry: the bus position is computed, not measured. |
| 🌗 | **Design tokens for Day and true-black Night (OLED)** | Contrast-checked to 4.5:1. |
| 📤 | **Local-first outbox** | Every write applies at once, is saved to disk and is sent in order; idempotent server, safe retries. |

```mermaid
flowchart LR
  T([👆 Driver taps]) --> O[(Outbox on disk)]
  O -->|replayed on top| UI[📱 UI shows server state + outbox]
  O -->|sent in order, retried with backoff| S[(Server)]
  S -->|polled every 15 s| Q[TanStack Query cache]
  Q --> UI
  S -->|409 / 404| D[Op dropped + one-line notice]
  S -.->|offline / 5xx| O
```

## 📱 Screens & features

Click a feature to expand it.

<details>
<summary>🔑 <b>Login</b>: phone or email + password, persistent session</summary>

Login with phone or email + password (client-side format check, server-side mock check). The session persists. Navy header with a time-based greeting, the form card under it, and **Log in** at the bottom in the thumb zone, kept above the keyboard. Show/hide password, inline errors with a shake, **Forgot password?** (points to dispatch) and **Use demo account** to fill both fields.

</details>

<details>
<summary>🙂 <b>Face ID unlock</b> (simulated): Welcome back, with password fallback</summary>

After the first password login a sheet asks once per account: "Unlock with Face ID next time?". With it on, a relaunch shows **Welcome back** (avatar, name, identifier) and the Face ID prompt opens by itself; the list is not mounted until it unlocks. A miss shakes and offers *Try Face ID again* / *Use password*; the second miss shows "Too many attempts" and opens the password form with the identifier filled in. Toggle it under **Unlock with Face ID** in the list footer.

</details>

<details>
<summary>🗓️ <b>My assignments</b>: grouped by day, the current job as a hero card</summary>

- Grouped by day (Today / Tomorrow / weekday), ordered by start time. The current job is highlighted, with "starts in 35 min" or "due 10 min ago". Pull to refresh, empty state, sync status line.
- Per day, the current job as a filled **hero card**, then the other open jobs as compact cards (each place shown once, under its own time), then a collapsed **✓ Completed (n)** fold. The fold opens in place; its cards show facts, not plan ("50 of 50 on board · on time"). It starts collapsed every day (state kept in memory per day).
- A job completed in this session stays the hero for 2.6 s with a green lap and "Done · on time", then folds away and the count bumps. When everything today is done, the day says "All of today's jobs are done ✓". Yesterday's completed jobs stay hidden (`groupByDay`, unchanged).

</details>

<details>
<summary>📄 <b>Assignment details</b>: times, places, bus, passengers, notes</summary>

Pickup and drop-off time and place, duration, bus plate and seats, passengers, client, job type, dispatch notes, itinerary, call-dispatch button.

</details>

<details>
<summary>🟢 <b>Live status</b>: one control, always the next step</summary>

One control that always shows the *next* step ("Slide · I'm on the way", …). Reversible steps are a slide; completing the trip is a hold bar that appears only after the last stop is checked in. No single accidental tap changes a status.

</details>

<details>
<summary>📍 <b>Stop check-in</b>: one big button, 5 s Undo</summary>

During the trip the job screen's *Now* card shows the next stop with one big **Check in** button; it turns green with a drawn ✓, offers **Undo check-in** for 5 s (even after the next stop has slid in), and the stops list below stays read-only, showing "15:31 ✓" or "16:10 · +25" per stop.

</details>

<details>
<summary>👥 <b>Head count</b>: one tap in the common case</summary>

**Start trip** opens a counter that defaults to the expected number (one tap in the common case), with large ± buttons. The job then shows "40 of 42 boarded · 2 missing".

</details>

<details>
<summary>📣 <b>Dispatcher changes</b>: blocking sheet with an old → new diff</summary>

The debug button changes the next open job on the server (scenario 1: pickup moved and delayed 15 min; scenario 2: more passengers and a bigger bus). A blocking bottom sheet covers whatever the driver is looking at, buzzes twice, and shows each change as ~~05:20~~ → **05:35**. It stays until the driver taps **Got it**, and status updates on that job are blocked until then. The acknowledgement goes through the offline queue, so it survives a restart even without signal.

</details>

<details>
<summary>🆘 <b>Need help?</b>: one-tap reports, breakdown slider, call dispatch</summary>

Three one-tap reports (*Running late*, *Stuck in traffic*, *Passenger issue*) as centred tiles with animated icons, a full-width **slide to report breakdown**, and a quiet **Call dispatch** row with the number formatted. Every report goes out at once through the offline queue and raises a popup that follows delivery (Sending… / Waiting for signal → Delivered · 15:41 → Seen by dispatch ✓, the last one mocked) with a 5 s **Undo** that withdraws the queued op or tells dispatch to ignore it. A sent report turns its tile yellow (dispatch knows, the problem is still open) until its 2-minute cooldown ends; tapping it again only shakes it. After a breakdown, Call dispatch turns yellow and rings until the report is undone.

</details>

<details>
<summary>🎙️ <b>Voice commands</b>: simulated recognition, real parser (EN / UK)</summary>

While a trip is under way, a mic is docked at the bottom of the job screen. Say "arrived", "running 15 min late", "stuck in traffic", "passenger issue", "what's next?", "call dispatch", "undo", in English or Ukrainian. Reversible actions run at once with a spoken or captioned reply and a 3 s **Undo**. Breakdown and complete trip always ask yes/no first. Anything unclear gets "Sorry, I didn't get that" and never triggers an action. Every button keeps working: voice is a shortcut. See [Key decisions](#%EF%B8%8F-key-decisions-and-trade-offs) for how it works.

</details>

<details>
<summary>🧭 <b>Directions</b>: Google Maps, Apple Maps or Waze</summary>

**Navigate to pickup** opens a small sheet that opens Google Maps, Apple Maps (iOS) or Waze through https universal links, so it works in Expo Go and falls back to the website when the app isn't installed. Coordinates are used when the job has them.

</details>

<details>
<summary>📶 <b>Offline</b>: "No signal" shade, queued count, "Back online"</summary>

A red *No signal* shade drops under the status bar after **two** failed syncs in a row (or at once when the driver does something while offline), with the queued count. When the queue has gone out it turns green ("Back online · 3 updates sent") and retracts. With the debug switch on, the shade therefore appears after the second sync attempt (up to ~15 s), or immediately on the next tap. The debug panel has a **Simulate offline** switch that makes every request fail as if there were no signal. Debug endpoints bypass it, so dispatch can still change a job while the driver is "offline".

</details>

<details>
<summary>☀️ <b>Screen stays on</b> during an active trip</summary>

On the way, Arrived and In progress keep the screen on, on the job screen and on the list while its hero job is under way; can be turned off with **Keep screen on during trips** in settings. A small sun in the job header shows when it's on.

</details>

## 🔍 Under the hood

Each section is collapsed; expand the one you need.

### 🗃️ Data model changes

**The current shape.** The brief's `asg-1042` as `GET /assignments` returns it mid-trip. The driver
started the trip with 46 on board, passed the first stop and reported traffic. Dispatch then added 6
passengers and swapped the bus, and the driver hasn't acknowledged that yet (`version` 2,
`acknowledgedVersion` 1). Optional fields are left out until they apply: a fresh job has no
`statusHistory`, `boarded`, `reports` or `passedAt`, and `notes` only appears on jobs dispatch wrote one for.
The type is `Assignment` in `src/entities/assignment/model/types.ts`.

```json
{
  "id": "asg-1042",
  "driverId": "drv-014",
  "type": "shuttle",
  "client": "Northfield Manufacturing",
  "bus": { "plate": "KLM-472", "seats": 57 },
  "start": {
    "time": "2026-12-02T05:20:00+01:00",
    "place": "Central Bus Station, Bay 4",
    "location": { "lat": 52.5076, "lng": 13.2797 }
  },
  "end": {
    "time": "2026-12-02T06:10:00+01:00",
    "place": "Northfield Plant, Gate 2",
    "location": { "lat": 52.5379, "lng": 13.2662 }
  },
  "passengers": 48,
  "itinerary": [
    { "time": "05:20", "stop": "Central Bus Station", "location": { "lat": 52.5076, "lng": 13.2797 }, "passedAt": "2026-12-02T05:24:10+01:00" },
    { "time": "05:35", "stop": "Market Square", "location": { "lat": 52.517, "lng": 13.3889 } },
    { "time": "06:10", "stop": "Northfield Plant", "location": { "lat": 52.5379, "lng": 13.2662 } }
  ],
  "status": "in_progress",
  "updatedAt": "2026-12-02T05:31:00+01:00",
  "version": 2,
  "acknowledgedVersion": 1,
  "changes": [
    { "field": "passengers", "from": "42", "to": "48" },
    { "field": "bus.plate", "from": "ABC-123", "to": "KLM-472" }
  ],
  "statusHistory": [
    { "status": "on_the_way", "at": "2026-12-02T04:58:00+01:00" },
    { "status": "arrived_at_pickup", "at": "2026-12-02T05:14:00+01:00" },
    { "status": "in_progress", "at": "2026-12-02T05:22:30+01:00" }
  ],
  "boarded": 46,
  "reports": [{ "id": "op-mif3k2a1-4-x7q2p9ab", "code": "traffic", "at": "2026-12-02T05:28:00+01:00" }]
}
```

The brief's envelope `{ driver, assignments }` is split in two: `driver` comes once with the login
response, and `GET /assignments` returns `{ assignments, serverTime }`.

<details>
<summary>New fields vs. the brief: <code>version</code>, <code>acknowledgedVersion</code>, <code>changes[]</code>, <code>reports[]</code>…</summary>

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

**Dates.** The seed is written for 2 December as in the brief. On reset the server slides the whole
timetable so the first job starts about 20 minutes from now. Every job moves by the same amount, so
the order and the gaps between jobs stay as in the brief, but the clock times follow the moment you
open the demo: at 16:38 the brief's 05:20 pickup becomes 17:00. Which job crosses midnight changes
with it. Whatever the hour, the first screen is a driver with the day ahead, not one who missed it.
An untouched schedule older than 2 hours is reseeded (sessions kept) when the server starts or the
web demo loads; once the driver has started a job, their work is kept for a day.
`--no-rebase` keeps the dates exactly as written.

</details>

### ⚖️ Key decisions and trade-offs

<details>
<summary>Outbox, idempotent server, wall-clock time, midnight, safety rules, state split, simulated biometrics and voice</summary>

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

**State management: server state and client state are kept apart.**

| | Server state (its source of truth is the server) | Client state (exists only on this phone) |
| --- | --- | --- |
| Where | TanStack Query cache (`['assignments', driverId]`), the outbox store, the session in the keychain | small `useSyncExternalStore` stores (`shared/lib/store`) and React state |
| What | the job list, queued writes, sync health (offline, server trouble, retry time), the session | notices and "job was removed" notes, the sign-in flow (locked, expired sheet, post-login prompts), theme, settings, sheets, debug switches |
| Read with | `useAssignments`, `useSyncStatus`, `useAssignmentActions`, `useAuth` | `useSyncNotices`, `useAuthFlow`, the feature's own hooks |

- **TanStack Query owns the list.** It polls every 15 s, backs off 5 → 15 → 30 → 60 s after a
  failure, and refetches when the app comes to the foreground (`focusManager` is wired to
  `AppState`). Requests fail instead of pausing, so a dead connection is noticed and shown.
- **The outbox stays the write queue.** It decides order, undo (withdraw a queued op or send a
  compensating one) and the reject cascade. TanStack mutations can't withdraw an op that is
  waiting for a retry, so each send runs as a single mutation with `retry: false`.
- **One pure transition, `applySyncEvent`, updates all three owners.** It keeps the query cache,
  the outbox store and the client notices in step, and it's tested in Node. A test checks that each
  event replaces only the parts it owns.
- **Saved data hasn't changed.** The list and outbox go to the same per-driver snapshot on disk as
  before, so there's no migration. The query cache in memory is cleared on logout.

**Storage is per driver and versioned** (`driver-app/v1/<driverId>/…`). An unsynced update can
never be sent under another account, and a driver who logs out with pending updates gets them
back on the next login. Bumping the schema version ignores old data instead of crashing.

**Dependencies kept to Expo's own set**: `expo-router`, safe-area and screens (the router's
peers), `@react-native-async-storage/async-storage` because persistence across restarts is a
requirement, and the motion/haptics set listed under *Design & motion*. The mock server uses only Node built-ins. Tests use `node:test`, so no Jest config is needed.

**Biometrics are simulated, behind `BiometricService`.** This is a demo that has to run the same in
Expo Go, on iOS, Android and the web, and be screen-recordable on demand. So there is no
`expo-local-authentication` and no device biometric API. `src/shared/lib/biometrics.ts`
defines `BiometricService` (`isAvailable`, `label`, `authenticate()`), and the only implementation is
a mock whose `authenticate()` opens `FaceIdModal`: an in-app HUD that imitates the system prompt
(labelled "Simulated"), "scans" for 1.2 s and reports whatever the debug tools set as the next result.
The session is not behind the simulated unlock (see *Security*); per driver, `driver-app/v1/<driverId>/account`
stores `biometricOffered`, `biometricEnabled` and the last identifier. The flow (password → offer →
signed in → welcome → scanning → …, two misses = lockout) is the pure, unit-tested `nextLoginStep()`
in `src/features/auth/model/loginFlow.ts`. Swapping in the real thing changes only `biometrics.ts`.
Face ID only unlocks a session the server still accepts: on launch the app asks `GET /auth/session`
(at most 2.5 s, `isSessionRejected` in `src/entities/session/model/sessionCheck.ts`). A 401 skips Welcome back and
opens the password form with the identifier filled in, so the driver identifies once. No signal or no answer
keeps Face ID, as before.

**Voice: simulated recognition, real understanding.** Speech-to-text for React Native is a native module
(e.g. `@react-native-voice/voice`), so it needs a development build. Expo Go ships only its bundled
native modules, and the Web Speech API exists only on web. So `src/features/voice-control/model/recognizer.ts` defines a
`Recognizer` interface (`start`, `stop`, `onPartial`, `onFinal`), and the demo implementation takes
the "heard" phrase from a picker in the listening sheet (chips plus "Type what the driver says").
It plays the phrase back as live transcription, then a final string. Silence for 7 s counts as
"didn't catch that". There's no speech-input dependency.

Understanding is real and pure:
- `parseCommand()` (`src/features/voice-control/model/parseCommand.ts`) normalises the text and runs ordered rules, so
  "broke down, we'll be late" is a breakdown. It works in English and Ukrainian, and pulls out
  minutes from digits or number words.
- JavaScript's `\b` is ASCII-only (`/\bзатор/` never matches), so the rules use Unicode
  lookarounds instead: `(?<!\p{L})…(?!\p{L})` with the `u` flag.
- `planCommand()` (`src/features/voice-control/model/voicePlan.ts`) applies the same guards as the buttons:
  - `canCheckIn` / `nextStopIndex`;
  - `canTransition` / `advanceBlockedReason`;
  - the report cooldown, now `activeReport()` in `src/entities/assignment/model/reports.ts` and shared with the tiles.

  It answers instead of acting when nothing would change. "Complete" before the drop-off gets
  "Not yet. Check in at the drop-off first."
- The screen then runs each effect through the exact functions the buttons call: `checkInStop` /
  `undoCheckIn`, `sendReport` / `cancelReport`, the breakdown buzz + report, the hold bar's
  `completeTrip`, and `tel:` via `dialDispatch`.
- Both are table-tested in `tests/voice.test.ts`.

**Spoken minutes are not sent to dispatch.** A report is only `{ id, code, at }` and `sendReport(id, code)`
has no minutes or note field, so "running 15 min late" goes out as the standard "Running ~10 min
late" report. The sheet says so ("Running late · ~15 min heard / sent as …"), and no reply claims
otherwise.

Replies are always shown as a caption. With **Speak voice replies** on (list footer, off by default),
they are also read aloud with `expo-speech`.

**Demo controls** (debug block in the list footer): **Next Face ID: Success / Fail**, and **Lock app
(simulate relaunch)**, which returns to Welcome back without killing the app. **Voice demo phrases**
opens the job that's under way with the mic on and "says" the chosen phrase there.

</details>

### 🔒 Security

<details>
<summary>What's done in the app, and what production still needs</summary>

What the app does, and what a production build would still need. The mock server is a development
tool, not a hardened backend.

**Done in the app**
- **The session token is in the keychain / keystore** (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`),
  not in AsyncStorage. An install that still has it in AsyncStorage is moved over on the next start.
  Android cloud backup is off (`android.allowBackup: false`). Web has no secure store, so there the
  session stays in localStorage: fine for the demo, a production web build should use an httpOnly cookie.
- **Nothing from the server or the disk is trusted by type alone** (`src/entities/assignment/model/guards.ts`, `src/entities/session/model/guards.ts`, tested).
  A reply with the wrong shape is treated as a server error (kept and retried), never applied. A damaged
  saved file can't crash the start: unreadable jobs are dropped until the next sync, readable queued
  updates are kept.
- **Sign-out ends the session on the server** (`POST /auth/logout`, best effort so it works offline)
  and removes the token from the device.
- **Links built from server data are checked**: `tel:` only for a plainly written number (no `*`, `#`,
  `,`, `;`), map links only with finite, in-range coordinates; everything else is URL-encoded.
- **Per-driver storage**: one driver's queued updates can never be sent under another account.
- Routes are guarded by `Stack.Protected`, so a `driverapp://assignment/…` deep link can't open a job
  while signed out or locked. The password is never stored; only the last identifier is.

**Before production**
- `EXPO_PUBLIC_DEBUG_TOOLS` defaults to **on** and the login screen shows the demo account, because
  this is a demo. A release build must set it to `false` (better: default it to `__DEV__`) and drop the demo hint.
- The API is plain `http` to a LAN host. Production needs `https` only (`EXPO_PUBLIC_API_URL`), and
  ideally certificate pinning for a fleet app.
- Tokens never expire and there is no refresh; a 401 asks for the password again.
- The cached schedule (client names, places, notes) stays in AsyncStorage per driver after sign-out, so
  queued updates survive. On shared phones, clear the cached list on sign-out and keep only the outbox.
- Face ID is simulated: "locked" is a screen, not a cryptographic gate.
- Mock server: plain-text passwords in `src/shared/api/mock/seed.json`, open CORS, listens on all interfaces (so a phone on
  the LAN can reach it), `/debug/reset` and `/debug/fail` need no token, and the sign-in lockout is per
  identifier (anyone can lock a driver out). Run it on a trusted network only.

</details>

### 🎨 Design & motion

<details>
<summary>"Rukh" design system, Day / Night themes, slide &amp; hold, sheets, haptics, dependencies</summary>

> 🎨 **Style guide:** [andrewsl105.github.io/driver-app](https://andrewsl105.github.io/driver-app/): colour, type, spacing, motion, components and screens of the "Rukh" design system.

The visual layer follows the "Rukh" design system with a navy primary, `#001c4f` (`src/shared/ui/theme.ts`). Its Night counterparts (`#1c6cff` brand, `#3d82ff` in progress) are derived from it by the Rukh rule: same hue, the lightest shade that still carries white text at 4.5:1.

**Themes.** *Day* (brand blue header, light panel) and *Night* (true black, cards outlined with a
hairline instead of a shadow). Auto follows the system. The switch is the sun / moon button in the list
header, left of the avatar: a tap flips Day ↔ Night, a long-press opens a sheet with Auto / Day / Night
(saved in AsyncStorage). A theme switch repaints at once: animated colours are driven by
numbers (`interpolateColor` over the current palette), never by tweening colour strings.

**Theme reveal.** On top of that instant repaint, the new theme spreads over the screen as a circle growing
from the button (`themeMotion`: 650 ms reveal, 500 ms sun ↔ moon morph, `easing.out`), while the icon morphs.
`ThemeTransition` (`src/shared/ui`) snapshots the app in the old theme with Skia's `makeImageFromView`,
covers the screen with it, switches the theme underneath, and cuts a growing even-odd hole in the snapshot.
The web build does the same with the browser's View Transitions API (`ThemeTransition.web.tsx`), so the
web demo doesn't download Skia. Reduce Motion: a 200 ms crossfade, no circle, no morph. A snapshot that
fails or takes over 150 ms means an instant switch, never an error. The rules (`nextScheme`,
`revealRadius`, `shouldAnimate`) are pure and tested in `src/shared/lib/themeSwitch.ts`. The splash
screen stays up until the Onest fonts, the theme preference and the session are loaded. Where a
token pair would fail 4.5:1 (white on the bright Night danger/success/sky), the text uses the dark
`onWarn` ink instead.

**Layout.** A coloured header holds the status bar, a one-line sub and the title; the content panel
overlaps it by 30 px. The current job is a filled navy hero card with the trip on its border
(see *Hero card & route border*); other open jobs are compact white cards with the start and end
times as the big figures, each place once under its time, and small *TRANSFER* / yellow *CHANGED*
badges next to the plate.

**Slide or hold, never a tap.** Reversible status steps use `SlideToConfirm`: released before 85 %
it springs back and nothing happens; reporting a breakdown is the same slide on a danger track.
Completing the trip is a 1.2 s hold bar (draining at 3× when released early; the action runs as the
finger lifts). All of them expose an `activate` accessibility action, so screen-reader users confirm
with a double-tap.

**Sheets and toasts.** `SheetHost` (mounted once in `_layout.tsx`) renders every popup as a bottom
sheet with a spring, scaling the screen behind to 0.94. Blocking sheets (dispatcher change, head
count) ignore swipe, backdrop and Android back; others close on a swipe past 30 % or a backdrop tap.
Toasts carry server notices and report confirmations with Undo. `grep -r "<Modal" src` is empty.

**Motion rules.** Reanimated on the UI thread, transform and opacity only (plus the specified colour
flashes). Every duration lives in `motion`. Only the live pulses loop (current stop, active status
dot). With Reduce Motion on, pulses and chevrons don't run, springs become timings and sheets fade;
functional animations (hold, snap-back, sheets) pass `ReduceMotion.Never` so a hold can't fire on
touch-down. Cards rise in on the first load only, never on refresh or polling.

**Haptics** (`src/shared/lib/haptics.ts`, no-op on web):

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
| `@expo/vector-icons` | The phone, wrench, map-marker and other glyphs (Expo's own icon set; installed explicitly so imports resolve). |
| `react-native-svg` | Draws the hero's route border, checkpoints and bus (SVG is the only way to stroke a partial rounded-rect path). |
| `expo-keep-awake` | Keeps the screen on while a trip is under way (dashboard mount, readable at a glance), behind the "Keep screen on during trips" setting (on by default). In Expo Go; on web it uses the Screen Wake Lock API and silently does nothing where that's missing. |
| `expo-secure-store` | Holds the session token in the keychain / keystore instead of AsyncStorage (see *Security*). In Expo Go. |
| `expo-network` | Watches the phone's own connection: airplane mode shows **Offline** at once, requests fail fast instead of waiting out the timeout, and the app syncs as soon as the connection is back. Only `isConnected` counts, so a Wi-Fi that reaches the LAN mock API but not the internet stays online. In Expo Go. |
| `expo-speech` | Optional spoken replies to voice commands, behind the "Speak voice replies" setting (off by default). In Expo Go, no permission needed. |
| `@shopify/react-native-skia` | The theme reveal: snapshots the screen (`makeImageFromView`) and draws it with a growing circular hole. In Expo Go. Not loaded on web, which uses View Transitions. |
| `expo-system-ui` | Needed on Android for `userInterfaceStyle: automatic` (Auto theme follows the system) and sets the root background per theme. |

No UI kit, bottom-sheet or animation library beyond these: the sheet host, toast, slide and hold are
built here on Reanimated and Gesture Handler.

</details>

### 🧱 Job screen hierarchy

<details>
<summary>Three zones (Now · Stops · Need help?) and one primary action</summary>

While a trip is in progress the job screen has three zones and **one** primary action:

1. **Now**: the next stop (time in 44 px, name, "in 4 min" / "Due 3 min ago"), a mini route, and
   the only filled brand element on screen, **Check in**. It is the only outlined card. After the last
   stop the button becomes the *Hold to complete trip* bar, so completing never competes with checking in.
2. **Stops**: read-only. Planned time, node, name and what actually happened. No buttons here: the
   action lives only in *Now*.
3. **Need help?**: a recessed panel (surface-2) with reports, the breakdown slider and the call row.
   It is clearly secondary: no brand fill, and the call row is quiet until a breakdown makes it urgent.

Each fact appears once. The header holds only a 48 px back button and the client name (`src/widgets/screen-header/ui/JobHeader.tsx`):
the status and head count are in *Now* and *Stops*, and punctuality is the chip in the Now card's time
row. There is no pill or step bar on this screen. Zones are told apart by their
surface (outlined, white, recessed), not by extra borders. Colour carries meaning: yellow = dispatch
knows and the problem is still open; green = done; red = late or broken down.

Two data fixes came with it: stop times only roll over to the next day when they jump back more than
12 h (a pickup listed a minute before `start.time` was being planned for *tomorrow*, showing
"1182 min early"), and any delay over 6 h is treated as a data error and not shown. Being more than
15 min early is not shown either (`shownDelayMinutes` in `src/entities/assignment/model/schedule.ts`): it means the driver
checked in long before the plan, a data or testing artefact.

**Back navigation.** Back calls `router.back()` (or `router.replace('/')` on a cold deep link with no
history), never `push`. The root Stack gives the job screen `animation: 'slide_from_right'`, so a pop
slides the job out to the right while the list returns from the left: the native pop with its parallax
on iOS, native tweens on Android. Swipe-back is on (`gestureEnabled`, plus `fullScreenGestureEnabled` for
swiping from anywhere). On iOS 18 and below, react-native-screens runs the full-screen swipe as
`simple_push`, so a swipe there has no parallax. `animationDuration` is not set: it is iOS-only and
ignored for these animations. **Web** has no native stack animation: screens change without a slide.
This is accepted, not faked.

</details>

### 🛞 Hero card & route border

<details>
<summary>The trip as one lap around the card; the bus position is computed, not measured</summary>

The hero card shows the **next point**, not the whole job, stacked the way a driver reads the road:
a small context label ("Pickup", "Next stop"), the **stop name** at 30 px (wraps, never truncated),
the gate or bay on its own 18 px line, then the **time** at 44 px with one chip on the same row ("in
13 min", "10 min late", "leaves 15:30", "Done · on time"). A footer says what comes after. A relative
time over 12 h for a job underway is treated as a data error and the chip is hidden. Compact cards
show only place names (the gate or bay lives on the job screen), and their duration never truncates:
it switches to "1h 55m" when the column is tight.

Its border is the trip as **one lap** (`src/entities/assignment/model/routeProgress.ts`, pure and unit-tested). The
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

</details>

### 🗂️ Project structure

<details>
<summary>Feature-Sliced Design layers, public APIs and per-slice text</summary>

`src/` follows [Feature-Sliced Design](https://feature-sliced.design). Layers, top to bottom; a module
imports only from layers below its own, and slices in one layer never import each other:

```
server/
  index.mjs        mock API host (node:http) around src/shared/api/mock, persists to server/data/db.json
src/
  app/             FSD app layer = Expo Router. _layout.tsx composes the providers; every route file is a
                   one-line re-export of a page (plus its ErrorBoundary). Nothing else lives here.
  pages/           assignments (the list), assignment-details (the job screen), login
  widgets/         screen-header (JobHeader, OfflineShade, ConnectionPill), route-card, completed-fold,
                   settings, debug-panel (all demo tools, incl. the /debug API calls)
  features/        auth (password form, welcome back, simulated Face ID, session-expired sheet, loginFlow),
                   voice-control (recognizer, parseCommand, voicePlan, VoiceBar/VoiceSheet),
                   report-problem (DispatchPanel, tiles, breakdown slide, report popup),
                   check-in-stop (NowCard), board-passengers, acknowledge-change (ChangeAlert),
                   navigate (directions sheet), keep-awake
  entities/        assignment: types, guards, status machine, schedule/time, itinerary, route, reports,
                     sync model + flushOutbox (pure), AssignmentsContext (TanStack Query + outbox), api,
                     cached snapshot,
                     and the cards that show a job (HeroCard, CompactCard, StopsList, VehicleCard, DiffHighlight…)
                   session: types, guard, AuthContext, login/logout api, keychain session store
  shared/          api (request client, error model: classify + userMessage + backoff, debug switches,
                   mock/: the mock API's routes + seed shared by the server and the web demo, demoBackend),
                   config (API URL, sync interval), lib (biometrics seam, haptics, phone, copy, i18n, storage),
                   i18n (shared text: errors, actions, empty states),
                   ui (theme + tokens, components, SheetHost, SlideToConfirm, states/, icons/)
tests/             unit tests for the pure modules
scripts/
  check-layers.mjs the FSD import rules, run by `npm run check`
```

Each slice has a public API, `index.ts`. Other slices import only that file, never its internals.
An entity also has `core.ts`: the platform-free part of its API (types and rules, no React or React Native).
`index.ts` re-exports it. Platform-free code (pure feature models, the node tests) imports
`core.ts`, so the tests compile without React Native. `shared` has no barrels: import the module itself.
Imports stay relative, not `@/` aliases, because the tests are compiled by plain `tsc` and run in node.

**Text.** No user-facing string is written in code. Every slice that shows text has `i18n/en.json` and an
`i18n/index.ts` that exports `t = createT(en)` (`shared/lib/i18n`). `t('welcome.switchAccount', { name })`
is type-checked against the JSON, so a missing or misspelt key fails the typecheck. Sentences are
`{placeholder}` templates, plurals are `_one` / `_other` keys picked with `plural(n)`. Errors, common
actions and empty states live once, in `src/shared/i18n/en.json`. Only English for now: a second
language is another JSON file per slice plus a locale switch in `createT`.

</details>

### 🔌 Mock API

<details>
<summary>Endpoints of the zero-dependency Node server</summary>

The routes and rules live in one platform-free module, `src/shared/api/mock/mockApi.mjs` (with the seed and
place helpers next to it). Two hosts share it: `server/index.mjs` wraps it in `node:http` with the data in
`server/data/db.json`, and the web demo build (`EXPO_PUBLIC_DEMO=1`, `npm run export:demo`) answers requests in
the browser through `src/shared/api/demoBackend.ts`, with the data in `localStorage`. The demo reseeds by itself
when the data is from an earlier day. `.github/workflows/pages.yml` publishes it on every push to `master`, at
`/app/` next to the style guide.

| Method | Path | Notes |
| --- | --- | --- |
| POST | `/auth/login` | `{ identifier, password }` → `{ token, driver, dispatch }` |
| POST | `/auth/logout` | ends the token's session |
| GET | `/auth/session` | 200 while the token is signed in, 401 once it isn't; asked on launch before Face ID is offered |
| GET | `/assignments` | jobs for the token's driver |
| POST | `/assignments/:id/status` | `{ from, to, at, boarded? }`, idempotent, 409 on an invalid transition or an unacknowledged change |
| POST | `/assignments/:id/ack` | `{ version }` |
| POST | `/assignments/:id/stops` | `{ index, at }`, in order and only while in progress; a retry returns 200 |
| POST | `/assignments/:id/reports` | `{ reportId, code, at }`, idempotent by `reportId` |
| POST | `/debug/dispatcher-change` | changes the driver's next open job |
| POST | `/debug/reset` | re-seed; keeps sessions; clears debug failures and sign-in lockouts |
| POST | `/debug/fail` | `{ kind, times? }` makes the next requests fail, see "Empty & error states" |
| POST | `/debug/scenario` | `{ name: 'empty' \| 'no-today' \| 'all-done' }` reshapes the driver's schedule (needs the token) |

Wrong passwords: the 5th in a row for one identifier pauses sign-in for 5 minutes (`429 { retryAfterSec }`).

</details>

### 🧯 Empty & error states

<details>
<summary>Principles, the error model, UI patterns, and how to trigger all 15 states</summary>

Visual reference: "Empty and error states" (15 states in 5 groups, each with its pattern named).

### Principles

1. **Never blank, never raw.** No empty white screen, no "Error 500", no stack trace, no `[object Object]`.
2. **Every state answers three questions:** what happened, **is my work safe**, and what do I do now (at least one action).
3. **Keep data visible.** With a cached schedule we show it, dimmed to 72 %, and state the time of the saved copy once. A full-screen error is only for when there is **nothing** to show.
4. **Match loudness to impact.** Red means the driver can't proceed. Yellow means check this, or something is degraded. Muted means simply empty. Green is a good empty ("all done").
5. **Retry automatically** with backoff (5 s → 15 s → 30 s → 60 s, capped), and still offer a manual retry and a human (Call dispatch).
6. **Speak driver language:** "Can't reach dispatch", not "Network request failed".

### One error model

`src/shared/api/errors.ts` is pure and unit-tested.

- `classify(err)` maps anything thrown to `offline · server · unauthorized · conflict · not_found · validation · rate_limited · unknown`.
- `userMessage(kind, ctx)` returns the `{ title, body }` every surface shows. No component writes its own error strings; empty-state copy lives in `src/shared/lib/copy.ts` (job summaries in `src/entities/assignment/model/summary.ts`).
- `api.request` keeps the status even when the body isn't JSON, so an unreadable reply classifies as `server`.

What a failed **update** does (`src/entities/assignment/model/flushOutbox.ts`):

| Kind | The queued update | The driver sees |
| --- | --- | --- |
| offline, server (5xx), rate_limited | kept; the flush stops and the sync loop retries with backoff | shade or yellow banner |
| unauthorized (401) | kept; sync pauses | "Please sign in again" sheet |
| not_found (404) | it and every other op for that job are dropped and logged | "This job was reassigned" |
| conflict (409), validation, unknown | dropped with the ops built on it; the server's copy is applied | one-line toast |

> Change in outbox behaviour: before this pass, a 5xx on an update counted as a rejection and dropped the op. Now it is retried like a lost connection, so "Your updates are saved on this phone" is true. Nothing else about storage or sync changed.

On the login route a 401 means a wrong password, so login classifies its own failures (`loginError` in AuthContext).

### Patterns (`src/shared/ui/states/`)

| Pattern | Component | When |
| --- | --- | --- |
| Empty state (list) | `EmptyState` | nothing to show, nothing wrong |
| Section empty | `SectionEmpty` | one day or zone is empty but the screen isn't |
| Success empty | `EmptyState variant="success"` | everything done |
| Skeleton | `SkeletonList` | first load with no cache |
| Full-screen error | `ErrorScreen` | an error **and** no data to show |
| Inline banner | `InlineBanner tone="warn" \| "danger" \| "info"` | a degraded state while data stays usable |
| Toast | `useToast` (SheetHost) | a one-line outcome after an action (409) |
| Blocking sheet | SheetHost, `SessionExpiredSheet` | the driver must act before continuing (401) |
| Error boundary | `AppErrorBoundary` + each route's `ErrorBoundary` | a render crash |

Shared visual rules:

- Art is a 108 px rounded square (radius 34) with a 56 px icon, tinted by tone: `surface`, `dangerSoft`, `warnSoft`, `successSoft` or `skySoft`.
- Title is 22/800; body is 15/500 muted, max width 300.
- Actions are full width and 56 px: one primary and an optional secondary.
- An optional green safety chip, e.g. "✓ 2 updates saved · they’ll send after sign-in".
- Icons (`src/shared/ui/icons/StateIcons.tsx`): calendar, calendar-check, cloud-off, server, lock, swap-document, dotted route, warning triangle, pin-off.

Accessibility:

- Error titles are `accessibilityRole="alert"`. Banners and toasts are announced once.
- Countdowns are announced at their start and end only; the ticking text is never a live region.
- No title has `numberOfLines`, so 130 % text wraps instead of truncating.

### How to trigger each state

Open **Debug · simulate dispatch** at the bottom of My assignments. It holds the chips under "Empty & error states", the "Simulate offline" switch and **Reset mock data**, which undoes every scenario. The same failures are available over HTTP with `curl -X POST localhost:4000/debug/fail -H 'Content-Type: application/json' -d '{"kind":"500","times":3}'`.

| # | State | How |
| --- | --- | --- |
| 1 | No jobs at all | chip **No jobs at all** (`/debug/scenario {name:"empty"}`) |
| 2 | Nothing today, jobs later | chip **Nothing today** |
| 3 | All done today | chip **All done today** |
| 4 | Job without stops | open the 00:15 Riverside Depot transfer (only pickup + drop-off) and start the trip: the Stops zone shows "Direct transfer" |
| 5 | Offline, no cache | chip **First launch, offline** (forgets the saved schedule, keeps the outbox); turn "Simulate offline" off to recover |
| 6 | Offline with cache | switch **Simulate offline** (the shade appears after 2 failed syncs, or at once with a queued update) |
| 7 | Server error 5xx | chip **Server error ×3 (500)**: yellow banner, automatic retries after 5 s and 15 s fail too, the one after 30 s recovers |
| 8 | Slow first load | chip **Slow first load** (the next request waits 12 s) |
| 9 | Job reassigned | chip **Reassign next job in 10 s (404)**, then open the next job and wait for the next sync, or slide a status |
| 10 | Status rejected (409) | chip **Next update rejected (409)**, then open a job and slide its status |
| 11 | Maps can't open | chip **Maps can’t open**, then on a job tap **Navigate to pickup** and pick an app |
| 12 | Session expired (401) | chip **Session expires (401)**. To see the safety chip: turn on Simulate offline, queue an update (slide a status), tap **Session expires (401)**, then turn Simulate offline off; the flush hits the 401. **Use Face ID** shows when Face ID unlock is on |
| 13 | Wrong password | log out, type a wrong password: the identifier you typed stays |
| 14 | Too many attempts | 5 wrong passwords in a row. To lift the pause: `curl -X POST localhost:4000/debug/fail -d '{"kind":"clear"}' -H 'Content-Type: application/json'` (or restart the mock server), then reload the app, since its countdown runs on its own |
| 15 | Render crash | chip **Crash this screen**, then **Reload the app** |

Other kinds: `{"kind":"429"}` (rate limit, shown like a server problem outside sign-in), `{"kind":"off","times":3}` (drop the connection), `{"kind":"clear"}`.

"Job without stops" here means no stops *between* pickup and drop-off. The itinerary always carries those two, and the trip flow runs on them.

</details>

## 🗺️ What could be added next

Ordered roughly by value to drivers and dispatch.

### For drivers

- [ ] 📸 **Photos and notes per trip.** The driver attaches a photo (damage, a lost item, a blocked bay) or a short note, sent through the same offline outbox.
- [ ] 🧰 **Pre-trip vehicle checklist.** A short required check before "I'm on the way" (tyres, lights, cleanliness, fuel, first-aid kit), each item one tap; any "not OK" creates a report to dispatch.
- [ ] 🔎 **List filters.** Today / Tomorrow / This week as a segmented control in the header, remembered per session.
- [ ] 🔊 **Spoken and distinct alerts in the background.** Text-to-speech for critical events ("Pickup moved to Bay 7") and a different sound per type (change, reminder, message from dispatch).
- [ ] 🕶️ **Glance view while driving.** Turns on automatically while on the way or in progress: a black-and-white full screen with the next stop, the time and one action.
- [ ] ⏱️ **Auto-lock** after time in the background, never during an active trip.
- [ ] 🔔 **Push notifications for dispatcher changes**, with acknowledgement from the notification itself.
- [ ] ⏳ **Send the spoken minutes.** Add `minutes?` to the report op and the API, so "15 min late" reaches dispatch as said.

### Platform

- [ ] 🧬 **Real recognition and biometrics.** On-device speech-to-text and `expo-local-authentication`, behind the existing interfaces (one file each).

  <details>
  <summary>How the swap works</summary>

  - **Biometrics:** replace the mock in `src/shared/lib/biometrics.ts` with `expo-local-authentication`
    (`hasHardwareAsync` + `isEnrolledAsync` → `isAvailable`, `authenticateAsync` → `authenticate`,
    mapping its errors to `not_recognised` / `cancelled` / `lockout`). That one file is the whole swap.
    The session token is already in `expo-secure-store`; with real biometrics I'd put it behind the
    same unlock (`requireAuthentication`).
  - **Voice:** swap `src/features/voice-control/model/recognizer.ts` for on-device speech-to-text in a
    development build (the parser and planner stay as they are). Then add a wake word ("Hey Rukh"), so
    the driver never has to touch the phone at all.

  </details>

- [ ] ⚡ **Live updates.** Replace polling with server-sent events or a websocket, and use ETags for cheap refreshes.

### Quality & insight

| | Tool | Goal |
| :---: | --- | --- |
| 🧪 | **Maestro** E2E flows | login → status → restart → still there |
| 🌍 | **Localisation** (DE / UK) | Another `en.json` per slice plus a locale switch in `createT` |
| 🐞 | **Sentry**: crashes and performance | Find out about crashes before drivers report them |
| 🔥 | **Microsoft Clarity**: heatmaps and session replay | See where drivers tap and where they miss |
| 🧫 | **PostHog** (optional): post-hoc analysis and experiments | A/B tests with feature flags, e.g. show Glance view to 20% of drivers and compare |

### 🚧 Left out (for now)

- Free-text reports and photos (e.g. of a breakdown). The one-tap codes cover the common cases.
- Real push notifications for dispatcher changes. Polling every 15 s stands in for them.
- A real token refresh: a 401 asks the driver to sign in again (or, simulated, re-uses the session after Face ID). i18n, and E2E tests on a device.
- DST: the rebase uses a fixed UTC offset per job, which is fine for the demo window.
