# App: merge record and on-device checklist (T22–T25, T31)

The merge of `app-src/` into `app/` was done on Dec 11 (`app-src/` removed); the items below that are still open are checks on the phone.

`app/` is created by T06 (`npx solana-mobile@latest create`, template `expo-kit-wallet`). The app was written here first, against PLAN B9's layout (`app/` routes, `src/api`, `src/ui`, `src/receipt`, `assets/samples`). Pure logic is in `src/logic/` and `src/config/`, and is tested from the backend's Vitest (`../app/test`), so the UI only lays out strings.

## Copy

- [x] `app-src/src/*` → `app/src/` (keep the template's own `src/` files; no name clashes expected: check `src/ui`, `src/api`).
- [x] (Dec 11: index, handle-share, check/[id], how/[id], receipt/[hash], +native-intent in `app/src/app/`; Home lists the samples) `app-src/app/*` → `app/app/`: `index.tsx` (replace the template's home, or move the template's wallet screen under another route), `handle-share.tsx`, `check/[id].tsx`, `samples.tsx`, `receipt/[hash].tsx`, `+native-intent.ts`. If the template already has `+native-intent.ts`, combine the two: the `expo-sharing` hostname goes to `/handle-share`.
- [x] `app-src/assets/samples/` → `app/assets/samples/`.
- [x] Tests: move `app-src/test/` to `app/test/` and change `backend/vitest.config.ts` (`../app-src/test` → `../app/test`) and `backend/package.json` typecheck (`../app-src/tsconfig.logic.json` → the moved file), or run them with the template's test runner. They import only `vitest`, `fast-check` and relative files.
- [x] Delete `app-src/` once `app/` builds and the tests pass from the new place (Dec 11; typecheck, lint and tests pass, no device build yet).

## Dependencies (PLAN B2 only)

- [x] `npx expo install expo-sharing expo-image-picker expo-asset` (expo-router is in the template).
- [x] `app.json` plugins (B2; experimental in the Expo docs, needs a new native build):
  ```json
  ["expo-sharing", { "android": { "enabled": true, "singleShareMimeTypes": ["image/*"] } }]
  ```
  If the template's Expo SDK has no receive-share support in `expo-sharing`, use the scoped fallback `expo-share-intent` (B2) in `handle-share.tsx` instead of `useIncomingShare`.
- [x] No other package. The app has no RPC URL or API key.

## Wire the placeholders

- [ ] `src/config/api.ts` `API_BASE_URL` = the Render URL (PLACEHOLDER(T07)).
- [x] `src/config/sources.ts` `SUPPORTED_SOURCES` = the sources registered in `backend/src/sources/index.ts` (`['DexScreener']` since Dec 10, checked by a backend test).
- [ ] `src/samples/index.ts`: the three samples (PLACEHOLDER(T25); `assets/samples/README.md`).
- [x] `src/receipt/wallet.ts`: `useWalletPort()` implements `WalletPort` with @wallet-ui/react-native-kit (Dec 11); the provider's client refuses RPC calls:
  - `connect`: the template's authorize/connect; return the account's base58 address.
  - `signMessage`: MWA `signMessages` on the exact bytes given; return the signature (or the signed payload, which the backend also accepts).
  - `signAndSendMemo`: the template's memo flow on **devnet**. One Memo instruction with the given text, the connected account as fee payer and signer, and the given blockhash and `lastValidBlockHeight` (from the backend, not an RPC). Send with `signAndSendTransactions` (not the deprecated `signTransactions`), and return the signature in base58.

## Check on the device (G3, G4)

- [x] `npx tsc --noEmit` in `app/` (the TSX here was written without React Native types available, so this is its first full typecheck).
- [ ] The picker returns the original bytes: the image SHA-256 in How we know equals `sha256sum` of the file on the phone (B3: no resizing or re-encoding). If the picker re-encodes, read the file through the share path or `expo-document-picker` instead, and log the change.
- [ ] Telegram → Share → Afterchart and Photos → Share → Afterchart open `handle-share` and show a result.
- [ ] Each state renders from a sample with airplane mode on; "Run again live" works online.
- [ ] Every error state is reachable (airplane mode, a PDF shared, a 9 MB image, rate limit) and readable.
- [ ] Receipt: Fake Wallet on an emulator completes "Sign receipt"; on the Seeker, "Anchor on Solana" shows the fee check, Seed Vault approves, and the receipt page shows the memo `afterchart:v1:{hash}`.
- [ ] Publishing the screenshot with a receipt works for both inputs: one picked from the gallery and one shared from Telegram (a `content://` URI after the share is cleared). Check `/r/{hash}/image` returns it. If the shared URI is no longer readable by then, the app says so (`image_unreadable`); then copy the bytes when the check starts, with `expo-file-system` after approval in docs/decisions, and log it.
- [ ] "Check again" after a slow finality check re-posts the same signature: the explorer shows one memo transaction only.
