# PROTOCOL v1: draft text (capture view and scope)

Status: DRAFT for the builder. v1 is due Dec 12, 2026, by 19:00 IST (PROTOCOL.md, versions table). Nothing here is in `benchmark/PROTOCOL.md` yet. v1 may add to v0. It may not change sections 1, 2, 4 (except "planned") or 5. Each block below says where it goes and why it is allowed there.

## A. Section 3, "For each capture": the capture view (addition)

Replace step 1 with:

1. Open the selected token's pair page in the supported app (section 4) and use the **capture view** for that source:
   - **DexScreener** (source #1): the `Info` tab, **not scrolled**. One screen must show all of:
     - the pair line `TICKER / QUOTE` with the chain and DEX line under it (for example `TWO / SOL`, `Solana > PumpSwap`);
     - the `PRICE USD` box;
     - the `5M 1H 6H 24H` change row with its values.

     If the token's banner pushes the pair line off the top, scroll **up** until the pair line shows. Do not scroll down past it. If all three cannot fit on one screen, capture the screen that shows the pair line and the change row, and write `view: partial` in `notes`. The capture stays in; hard cases are never removed (section 4).
   - **GeckoTerminal** (source #2): [BUILDER: fill in if GeckoTerminal is registered before v1; otherwise GeckoTerminal captures are not taken for the test set.]

Why this is an addition: section 3 says how a capture is taken. It does not touch the ground truth (section 1, the file-name time), the correctness rule (section 2), the selection of tokens (section 4) or the split (section 5). The view decides only what is on screen for a token already selected.

## B. Section 3, manifest `notes` (addition)

Add to the `notes` description: "the capture view used (`view: info-top`, or `view: partial` with what is missing)."

## C. Scope: Solana only (addition to "Supported sources", v1's list)

- **Scope:** Solana pools only. Section 4 already selects with the network filter set to Solana, so fresh test captures are Solana by construction.
- **Gallery screenshots:** a gallery screenshot from a supported source on another chain stays in (section 4: hard cases stay in). The expected answer for it is CAN'T DATE with reason `unsupported_chain` when the screen names the chain, and otherwise whatever the method returns. Under section 2 it can never be a correct DATED answer, because its pool is not on Solana.
- **Dev rows on other chains:** these are kept for OCR and parser checks only, marked in `notes` with the prefix `excluded: out of scope: chain (<network>)` (the `excluded:` prefix is what the scorer and the calibration read), and excluded from calibration and the dry run. This affects dev only, not the test set.

## D. What the capture view changes for the method (for the decisions log, not PROTOCOL)

- With the pair line on screen, the DexScreener pair rule reads the ticker and quote (Q44), and the chain line can name the chain.

## E. Pair or token address as a second identifier: measurement (Dec 11) and the view question

**Measured on the 26 dev captures: 0 of 26 show a readable address.**

- No OCR result (pass 1) has a `Pair` label, a token-address label or any base58 word of 32–44 characters (no `0`, `O`, `I` or `l`).
- **Two-pass agreement cannot be scored**, because there is nothing to agree on.
- **The only address text is the browser's URL bar**, e.g. `dexscreener.com/solana/hdn...`. That is a 3–4 character prefix, and Chrome shows it **lowercased**. Base58 is case-sensitive, so a lowercased prefix is not the address. It is also below the 6-character minimum (`MIN_FRAGMENT_CHARS`). Null, not a guess: it is not used.

**One screen cannot show everything at normal zoom.** S1-01 (Info tab, not scrolled) fills a 1080 × 2340 screen like this:

- top: status bar, URL bar, the site's header and the token name;
- pair line, chain line, the Twitter / Telegram row;
- `PRICE USD`, then `LIQUIDITY / FDV / MKT CAP`, then the `5M–24H` row;
- the `TXNS / VOLUME / TRADERS` block, a ticker banner, and the tab bar.

The `Pair` row sits further down the same tab, below the trading stats. So the ticker, price, change row and Pair address cannot share one screen at the default zoom.

**Options for the test capture view:**

| View | Shows | Gains | Costs |
|---|---|---|---|
| **1. Info tab, not scrolled (current draft, A)** | ticker / quote, chain, price, 5M–24H | Every number the matcher uses; the pair rule and chain rule are tested on it (S1-01) | No address. Identity comes from ticker + quote + day check (Q46). Common tickers (`TWO`: 60+ `/SOL` pools) stay CAN'T DATE `too_many_tokens` |
| 2. Info tab scrolled to the `Pair` row | address, some stats | Pins the pool outright | Loses the pair line, `PRICE USD` and probably the change row. Too few numbers to date: worse than 1 |
| 3. Browser zoomed out (e.g. 50–67 %) so the whole Info tab fits | everything | Address plus all numbers on one image | Text about half the size. Number OCR, tuned on full-size captures (0 wrong on 105 numbers), is unmeasured at that size; a wrong read is the expensive error. DexScreener may also abbreviate the address (`Hdng…D5mo`), which is a fragment, not a full address. Needs new dev-style captures and a re-run of the fixture check |
| 4. Two screenshots per capture | everything | Address and numbers both at full size | Breaks the one-image design in sections 1–3 (ground truth is one file's time). Not allowed by v1's rules |

**Proposal: view 1 for v1.** It is the only view whose OCR accuracy is measured, and identity failures end as CAN'T DATE (honest), never as a wrong DATED. **The trade-off:** coverage on tokens with common tickers. View 3 could raise it, but only after a measurement I can't make on existing data. Captures for it would have to be new. Captures after Dec 10 22:00 IST may not go into dev, so this is the builder's call (ACTIONS-FOR-ME item 15). If view 3 measures at 0 wrong numbers and reads the address exactly on both passes, it could become v1's view before Dec 12, 19:00. Otherwise v1 keeps view 1.

**What a measurement of view 3 needs in the engine:**

- the address row inside pass 2's crop (today the header box ends above the price boxes; it would have to cover the whole screen, which costs OCR time);
- a `fragments` spec for DexScreener anchored on the `Pair` label;
- base58 validation and exact two-pass agreement, which `parser.ts` already applies to fragments (`sameFragment`).

None of this is built until the builder picks view 3.
