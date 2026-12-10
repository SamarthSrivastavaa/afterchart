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
- The `Pair` address row of the `Info` tab is not on the capture-view screen; it sits further down the tab. No dev capture shows it (none of the 26 OCR results has a `Pair` label or a full base58 address), so whether OCR reads it exactly is **untested**. It is not proposed as a second identifier for v1. If the builder wants it, it needs dev-style captures scrolled to that row, and those can only be taken outside the test set.
