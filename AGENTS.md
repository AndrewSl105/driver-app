This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Architecture: Feature-Sliced Design

- `src/` layers, top to bottom: `app` (Expo Router routes, thin re-exports of pages) → `pages` → `widgets` → `features` → `entities` → `shared`. Import only from lower layers; never between slices of the same layer.
- Use another slice only through its public API, `index.ts`. When you add an export another slice needs, add it there.
- Platform-free code (pure models and anything the node tests load) imports entities from `core.ts`, never from `index.ts`.
- Keep imports relative. `@/` aliases break the node tests.
- `npm run lint:layers` enforces these rules, and is part of `npm run check`. See README "Project structure".

## State: server vs client

- Server state, meaning data whose source of truth is the server, lives in TanStack Query. The one exception is writes, which go through the assignment outbox (`useAssignmentActions`), never through ad-hoc `fetch` + `useState`.
- Client state never goes in the query cache. Keep it in a small store (`shared/lib/store`) or in React state, next to the code that owns it.
- Keep the hooks separate: `useAssignments`, `useSyncStatus` and `useAuth` are server state; `useSyncNotices` and `useAuthFlow` are client state. Don't merge them back into one context.

## Text: JSON per slice

- Never write user-facing text in code. Each slice keeps its text in `i18n/en.json` and reads it through `t()` from its own `i18n/index.ts` (built with `createT` from `shared/lib/i18n`). Shared text (errors, common actions, empty states) is in `src/shared/i18n/en.json`.
- User-facing means anything the driver sees or hears: JSX text, labels, accessibility labels and hints, toasts, spoken replies. Logs, error codes, storage keys, ids and regexes stay in code.
- Build sentences with `{placeholder}` templates in the JSON, not by joining strings in code. Plurals are `_one` / `_other` keys chosen with `plural(n)`.
- Reuse a shared key before adding a new one. Keys are type-checked, so a typo fails `npm run typecheck`.

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
