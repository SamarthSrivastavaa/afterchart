# Open questions and conservative readings

Each entry: the ambiguity, the reading chosen (the most conservative one consistent with PLAN.md), and what would change it.

## Q1 (T02) docs/PLAN.md is still in git history

Untracking it (commit `7862f97`) does not remove it from history. `git log --all -- docs/PLAN.md` lists `cca6258`, `62902db` and `7862f97`, and `cca6258` is already on `origin/main`. Removing it from the public history needs a history rewrite and a force push, which only you can decide. See ACTIONS-FOR-ME, item 1.

## Q2 (T04) Correctness rule in PROTOCOL v0

D1 lists the correctness rule under v1, but the T04 request asked for it in v0. Reading: v0 carries D5's rule faithfully (L = 120 s as the scorer's allowance, a strict L = 0 variant, six categories, the CW headline). It depends on no tolerance that is still to be calibrated, and registering it earlier is stricter. The full metrics list stays for v1; v1 must define "pool genuinely unknown" by adding to the rule, not changing it.

## Q3 (T04) Where the manifests live

The T04 row names `benchmark/ground_truth/manifest.csv` ("kept local"), D2 says test material lives outside the repository folder, and CLAUDE.md says dev work uses `benchmark/dev/`. Reading:

- dev manifest: `benchmark/dev/manifest.csv` (dev is used freely);
- test manifest and test images: outside the repository (for example `~/afterchart-private/`) until the frozen run;
- after the run, the test manifest is published at `benchmark/ground_truth/manifest.csv`, as B9 shows;
- T29's check (`sha256sum benchmark/test/originals/*`) runs on the private folder, not inside the repo. `benchmark/test/`, `benchmark/transforms/` and `benchmark/ground_truth/` are git-ignored until T42 as a safety net.

## Q4 (T04) Screenshot file-name pattern

The pattern has to come from your capture phone. PROTOCOL v0 has a PENDING marker for it, which must be filled before the push.

## Q5 (T04) File modified time after a USB copy

D2 cross-checks T\* against the file's modified time. Copying over USB (MTP) to Windows often sets the modified time to the copy time, which would exclude every capture. Reading: the rule stays as written, and the copy method is part of the v0 capture procedure. PROTOCOL section 3 has a PENDING marker: check on the first dev capture whether the MTP copy keeps the modified time; if not, use `adb pull -a`. Write the method into PROTOCOL before the push.

## Q6 (T04) Dev images in git

Dev screenshots can show wallet balances. Reading: dev images (`benchmark/dev/**`, png/jpg/jpeg/webp in either case) are git-ignored until you have checked them; add a checked image with `git add -f`. The dev manifest and OCR fixtures derived from them are committed, so check those for private text too.

## Q7 (T04) Gaps in D2–D4 closed in PROTOCOL v0

Locked rules must leave no selection freedom, so v0 adds, conservatively:

- a "capture" is a screenshot from a recorded session or an admitted gallery screenshot, so ad-hoc screenshots taken while testing the app on Dec 10–12 are not test captures;
- gallery screenshots are test only (D4 lists them under test; the dev rule covers fresh captures only), have `session_id = gallery` and no clock correction;
- the gallery cap takes the 20 most recent (minute history reaches about 30 days back, T02);
- the trending and new-pairs lists are used as they open by default, with the network filter on Solana;
- the test window is half-open, \[Dec 10 00:00, Dec 12 09:00) IST, on corrected T\*;
- derived copies and target counts are "planned", not locked, so the T35 fallback (Telegram only) is not a deviation.

## Q8 (T07) Running TypeScript without a build step

B2 says Node 22 LTS. The backend runs `node src/index.ts` with Node's built-in type stripping (Node 22.18 and later), so `package.json` requires `>=22.18` and Render needs `NODE_VERSION` set to a 22.x at or above that. `@hono/node-server` (Hono's own Node adapter) is added as part of Hono. Global `fetch` (Node's bundled undici) is used instead of importing `undici`.

## Q9 (T07) What the 60-call cap counts

B4 says "each check may make at most 60 calls". Reading: the cap counts logical data requests, cache hits included, so a check's state never depends on how warm the cache is or on passing 429s (reproducible `method_version`). Real HTTP attempts, retries included, are what the token bucket and the credit ledger count. The bucket allows a burst of 50 plus 400 a minute, so any 60 s window has at most 450 calls, under the key's 500.

## Q10 (T07) Retry-After longer than 5 s

B4 says retries honour `Retry-After`. Reading: a `Retry-After` above 5 s is honoured by not retrying within the check (the 429 is returned), since waiting would break the 30 s check deadline. No retry waits past the check deadline.

## Q11 (T07) `/health/deep` access

B4 says `/health/deep` is "for the monitor only". It has no secret in its output (plan, credits remaining, disk state). Reading: it stays unauthenticated; per-IP limits come with T20.

## Q12 (T10) The 5-candidate cap when a fragment is visible

B6: "If more than 5 remain and no fragment is visible, CAN'T DATE … Otherwise evaluate at most 5". With a fragment visible and more than 5 pools left (a token-address fragment keeps every pool of that token: the real Blip search has 9 pools of one token), "evaluate at most 5" would need a choice B6 does not specify, and B6 forbids silently assuming the most liquid pool. Reading: more than 5 remaining pools is always CAN'T DATE "too many tokens with this ticker". If the T03 survey shows sources print the token address (not the pair address), revisit: evaluating every pool of one token in order of reserve is the alternative, at more calls.

## Q13 (T10) Missing ticker

B6's search needs a ticker. Reading: an unreadable ticker ends the check as CAN'T DATE (`no_ticker`) without calling CoinGecko. The full-address fallback (T10 "if it fails") runs only after a ticker search found nothing or nothing matching the fragment.

## Q14 (T09) Two-pass agreement is strict

B5 says both passes must agree on every digit, and also that a letter inside a number is unreadable "unless the second pass reads a digit there". The second clause would let one pass decide a digit alone. Reading: strict. Any disagreement (digits, sign, suffix, notation) makes the field unreadable; only extra nulls, never wrong values. `passAgreement` returns the reason for the evidence bundle.

## Q15 (T09) Subscript-zero convention and per-source printing options

B5's example reads `0.0₄5123` as 0.000005123 (the subscript adds zeros after "0.0"). Several chart apps instead count every zero after the point (0.00005123). Getting this wrong makes every small price 10× off. Reading: the parser refuses subscripts until a source's convention is set, and the convention is decided per source from a T03 capture cross-checked against market cap ÷ supply. Likewise `$`, K/M/B suffix and thousands commas are per-source options from the survey, defaulting to the strict choice (commas off: OCR swaps `.` and `,`). Non-canonical numbers (leading zeros, subscripts for fewer than 3 zeros, values below 1e-30) are unreadable.

## Q16 (T10) Candidate details beyond B6

- "More than 5 remain" counts pools, not tokens (2 tokens with 3 pools each is CAN'T DATE). When every remaining pool belongs to one token the reason is `too_many_pools`, so the wording describes the record accurately; otherwise `too_many_tokens`.
- Surviving pools are always kept in the result (and the evidence bundle), even when the check cannot be dated.
- Page 2 is fetched when page 1 returned 20 rows, readable or not. If page 2 is also full, more same-ticker pools may exist; without a fragment that is CAN'T DATE `too_many_tokens` (the true token might be on page 3).
- Pools where the ticker is the quote token are rejected (`ticker_is_quote`, B6 keeps base-symbol matches only) and counted in `quoteSideTokens`.
- A fragment must show at least 6 base58 characters to be used; shorter ones are recorded as ignored. Every used fragment must match the pool or token address, so the T09 parser must emit only pair and token fragments (not wallet or transaction fragments).
- Budget, deadline, HTTP and parse failures during search end as CAN'T DATE (`search_budget_exceeded`, `data_timeout`, `data_unavailable`).
