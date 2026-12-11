# Afterchart app

Android app (Expo, from the Solana Mobile `expo-kit-wallet` template). Share or pick a chart screenshot; the backend dates it and the app shows THEN / NOW / AFTER and how it knows.

- **Design system:** `docs/design.md`, with tokens in `src/theme/`.
- **Routes:** `src/app/` (expo-router).
- **Pure logic:** `src/logic/`, tested with the backend's Vitest: `cd backend && npm test`.
- **Dev build:** `npx expo run:android`.
- **State gallery** (every result state, for screenshots): the Home screen's "State gallery (development)" button, development builds only.
- **Server:** the app talks only to the Afterchart backend (`src/config/api.ts`). There is no RPC URL and no API key in the app.

Template licence: `LICENSE` (MIT, Solana Mobile).
