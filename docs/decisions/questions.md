# Open questions and conservative readings

Each entry: the ambiguity, the reading chosen (the most conservative one consistent with PLAN.md), and what would change it.

## Q1 (T02) docs/PLAN.md is still in git history

Untracking it (commit `7862f97`) does not remove it from history. `git log --all -- docs/PLAN.md` lists `cca6258`, `62902db` and `7862f97`, and `cca6258` is already on `origin/main`. Removing it from the public history needs a history rewrite and a force push, which only you can decide. See ACTIONS-FOR-ME, "Pushing".

**Dec 9:** rewritten locally by the builder (`git log --all -- docs/PLAN.md` is empty). The public copy is replaced only after the force push (ACTIONS, "Pushing"). GitHub may still serve old commits by hash until a GitHub Support purge is requested.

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
- the test window is half-open on corrected T\*: \[Dec 10 00:00, Dec 12 09:00) IST as first drafted, changed by the builder on Dec 9 to \[Dec 10 12:00, Dec 12 09:00) IST, and again on Dec 10 to \[Dec 10 22:00, Dec 12 18:00) IST, with dev before Dec 10 22:00 IST (both before v0 was pushed; decisions log Dec 9, Q36);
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

## Q17 (T18) Which results get AFTER, and details B7 leaves open

- AFTER is computed for DATED results only. SEVERAL MOMENTS lists its windows without AFTER (computing it per window would multiply calls and invite reading one window as the answer).
- When a DATED window spans pools of one token ("uncertain between X and Y"), AFTER uses the first listed pool and names it.
- "Hours t in (b, now]" = hour candles whose start is after the window's last minute start and not after the capped horizon end; the hour containing the window is excluded.
- Liquidity: a 400 from the API, or a DEX other than PumpSwap or Meteora DAMM v2, gives "Liquidity events aren't available for this DEX". For windows before May 2026, the sum covers May 2026 onwards and says so (`coveredFrom`).

## Q18 (T11) Matching readings where B6 is silent

- **Missing data is never evidence.** Below the day level, a unit with no candle is "unknown": kept, checking no constraint, and the window containing it is marked incomplete. Only units that end before the pool's creation (`pool_created_at` from search) are "no record". An incomplete single window, or any candidate pool without a record, ends as CAN'T DATE `incomplete_record`, never DATED. (Review reproduced a confidently wrong DATED when an hour with no minute data was dropped.)
- **Near-miss test.** A doubled-tolerance window of another token counts at any distance; one of the same token within 30 min joins the pool list ("uncertain between"); one more than 30 min away counts. Any of these makes the result SEVERAL with the extra window marked weaker fit. If the doubled search finds more than 12 hours in a pool, the result is CAN'T DATE `near_miss_inconclusive`.
- **Width and constraints.** One window wider than W_max → CAN'T DATE `window_too_wide`. Fewer than 3 constraints checked across the window → CAN'T DATE `too_few_constraints_checked` (distinct from B5's extraction-level "too few readable numbers").
- **All pools without a record** → CAN'T DATE `no_record` (the PLAN's "history starts after this"). HTTP errors from CoinGecko → `data_unavailable`.
- **Search range.** The day call returns about 6 months; older history is not searched. DATED means "within [searchedFrom, now]", and the trace carries `searchedFrom`.
- **Gaps.** Windows merge when consecutive minute starts are at most 2 min apart (at most one infeasible minute between); the same rule merges same-token windows across pools. "More than 30 min away" is measured between window edges.
- **Fetching.** Hours are loaded across doubled-feasible days (a superset of B6's feasible days) so the near-miss test needs no second hour pass. Minute calls request only the rows needed (same number of calls as B6's "limit = 1000"). `before_timestamp` = last needed start + 59 s (the T02 probe returned the candle starting 38 s before `before_timestamp` 1794145418, closing that open item).
- (T18 review) "After the window" starts at b + 60 s, the end of the window's last minute, for U, D and liquidity alike (B7 writes (b, now] with b a minute start). Liquidity events are counted once each (by event id); a repeated cursor or a failure after the first page ends the scan with the sum marked "at least".

## Q19 (T19) Check pipeline readings

- Failures of the service itself are not results: OCR unconfigured or failing, and the credit floor, answer HTTP 503 with a plain message (the benchmark scores them as ERROR, never CAN'T DATE). Nothing is cached for them.
- CAN'T DATE results caused by a passing outage (`data_timeout`, `data_unavailable`) are not cached; every other result is cached by image SHA-256 and returned with `cached: true` and the original analysis time.
- An OHLCV response whose base token is not the requested token is refused (`data_unavailable`), so a price can never be read inverted.
- Market cap is not turned into a level constraint until a fixed total supply is known for the token (B6); it is extracted and shown, not used.
- AFTER runs only for DATED (Q17); if its own calls hit the budget or fail, the dating stands and `after_error` says why.
- The bundle carries the search trace (feasible days, hours, windows per pool) and the OCR pass-2 status, for "How we know".

## Q21 (T08) OCR pass 2 and Vision limits

- The 2× header crop is done for PNG with Node built-ins (`backend/src/png.ts`: inflate, unfilter, crop, nearest-neighbour 2×, deflate; exact and reproducible). Android screenshots are PNG. JPEG and WebP need an image decoder not in B2, so for them pass 2 is unavailable (`crop_unavailable`), every number fails two-pass agreement and the check is CAN'T DATE. That includes the Telegram-compressed transforms (T35), which then count as abstentions. Approving an image library (for example `sharp`, pinned) is your decision (ACTIONS).
- A second Vision call on the full image is not used as "pass 2": the same pixels through the same recogniser would agree by construction, and B5 specifies the 2× crop.
- Images larger than 7.8 MB are refused by OCR (`too_large`): Vision's JSON request limit is 10 MB and base64 adds a third. Uploads stay capped at 8 MB (B4), so 7.8–8 MB images answer 503.
- Pass-1 failures make the check answer 503 (`ocr_unavailable`, or 504 on the deadline); pass-2 failures are recorded in the bundle as a status code.

## Q20 (T12) Scoring the pool: strict reading

D5: a result is correct when it "names the true pool (or the true token, where the pool is genuinely unknown)". Reading: the scorer requires the true pool to be among the window's pools (a window "uncertain between X and Y" is correct if either is the true pool) and the token to match. A window naming only other pools of the right token counts as wrong. This can only add confidently-wrong cases, never hide one. v1 may define "genuinely unknown" by adding to this rule (Q2).

## Q22 (T12) How exclusions are recorded

D5: "N is the number of independent test captures after pre-registered exclusions". Reading: a manifest row whose `notes` starts with `excluded:` (followed by the reason) is excluded; the scorer drops it from N and lists it with its reason. PROTOCOL v0 section 3 states the convention, so it is fixed before any test capture.

## Q23 (T12) Clock correction is applied in the manifest

PROTOCOL section 1 corrects T\* by the session offset when it exceeds 2 s. Reading: `t_star_utc` in the manifest holds T\* after that correction (PROTOCOL v0 section 3 now says so), and the scorer uses it as is; `clock_offset_s` is recorded for audit. Applying the correction twice is the risk this avoids.

## Q24 (T19 review) Pipeline details

- A DATED result whose AFTER failed for a passing reason (`after_error` data_timeout or data_unavailable) is not cached, so AFTER is tried again next time; the dating itself is unchanged.
- Identical uploads in flight share one run (one id, one set of credits); the database keeps the first stored check for an image and never replaces it.
- The credit guard may take at most 2 s of the 30 s check; after that it uses the stored credit snapshot.
- A number counts as a constraint only when both OCR passes read it and agreed, enforced by the pipeline whatever the parser does; the ticker is used only when read.
- AFTER reuses the window's minute candles already fetched by the matching (B3 step 6).
- (Q24, T20 review) A second OCR pass lost to the check deadline answers 504, and one lost to a Vision outage 503: both are service failures, never cached (without pass 2 every number would fail two-pass agreement and the refusal would stick to the image). Pass 2 missing because the image cannot be cropped or has no header stays a result.

## Q25 (T20) Per-client limits

- The client for a limit is the address `TRUSTED_PROXY_HOPS` entries from the right of X-Forwarded-For (each trusted proxy appends what it saw; earlier entries are whatever the client sent), else the socket address; IPv6 is grouped by /64. Default 1 (Render's proxy). If Render sits behind another appending proxy, the value must be raised; this is verified on the deployed service (ACTIONS).
- Every POST to /v1/checks counts toward 20 per 10 min, including cache hits and 400/415 refusals: the limit runs before the body is read (cheap refusals) and cannot know cache status. 413s from the body limit are refused before it.
- `/health/deep` (which writes to disk) is limited to 60 per client per hour.
- Server time (`server_ms`) starts once the upload is in memory and is reported on results and on 422/503/504 service errors, never inside the bundle or the stored result. Uploads are cut after 60 s (`requestTimeout`).
- A file Vision rejects as not decodable (INVALID_ARGUMENT) answers 422 "This file could not be read as an image.", not cached.

## Q26 (T30) Receipt details beyond B4/B8

- `POST /v1/receipts` also takes `image_base64` when `include_image` is true: the server keeps no images, so publishing one means sending the same bytes again (SHA-256 must equal the check's `image_sha256`). Images are stored once per SHA-256.
- A receipt is published (page, canonical JSON, attestations, image) only after its message signature or its devnet transaction has verified; until then the routes answer 404. A receipt never signed is not published; unsigned receipts are to be deleted with the check records on Jan 31, 2027 (retention job: ACTIONS).
- `message-signature` accepts the 64-byte signature or MWA's signed payload (message followed by signature). Small-order public keys and signature R values are refused (they allow "signatures" for addresses nobody holds).
- The anchor transaction must be finalized, succeed, have the issuer as fee payer and signer, and contain exactly one top-level Memo instruction equal to `afterchart:v1:{hash}`. Polling runs on wall-clock time (60 s) through transient RPC errors. A repeat `/tx` call with the same signature returns the stored result (retrying only a failed Genesis check); another signature is 409.
- `GET /r/{hash}/attestations.json` serves the message, signatures, transaction (with an explorer link on devnet) and the Genesis result, for third-party verification.
- `GET /v1/solana/blockhash?pubkey=` also returns the devnet balance, for the app's fee check (T31), since the app holds no RPC.

## Q27 (T33) Third-party verification fails closed

`scripts/verify-receipt.ts` takes the backend URL as well as the hash (PLAN E writes `verify-receipt {hash}`). It reports FAIL unless the bundle re-hashes and at least one issuer attestation verifies independently of the backend: the message signature (checked locally) or the devnet anchor (fetched from a public RPC: finalized, succeeded, exactly one memo, fee payer = issuer). The summary line names what was verified, so a message-only PASS is not mistaken for the G4 anchor evidence.

## Q28 (T34) Monitoring readings

- "Two consecutive failures" (B4) is read as two failed probes two minutes apart within one run (longer than the 60 s `/key` failure cache), which alerts within ~32 minutes at the 30-minute schedule and tolerates the few seconds of 5xx a deploy causes. The run then fails (red history; GitHub also emails the author), the issue is assigned to the owner, comments are about hourly during an outage (at most one per 55 minutes, so a run starting a few seconds early does not skip to 90 minutes), and a healthy run comments "Recovered" and closes it.
- "The credit ledger is checked daily" (B4) is covered by every monitor run: `/health/deep` reports `credits_ok` against `CREDIT_FLOOR`, and low or unknown credits open a separate issue (the service stays 200: low credits pause new checks, not the service).
- GitHub runs scheduled workflows on a best-effort basis; minutes are free for public repositories. At every 15 minutes, 96 runs a day would exceed the Free plan's minutes in December for a private repository; the builder set the schedule to every 30 minutes on Dec 9.
- The load test needs 30 simultaneous checks, more than the 20-per-client limit allows from one address: run it against a local instance, from two networks, or with `TRUSTED_PROXY_HOPS=2` and `--spoof-xff` temporarily on Render.
- (Q21, update Dec 9) The builder approved `sharp` (pinned 0.35.5, libvips 8.18.7, native build asserted at startup and shown by `/health`). JPEG and WebP now get their 2× header crop; they no longer always abstain. A pass 2 that Vision refuses for size or decoding is recorded as `crop_unavailable` (a property of the image, so CAN'T DATE), not a 503.

## Q29 (T08, sharp) The orientation tag is read only to refuse

CLAUDE.md forbids using EXIF. For JPEG and WebP crops the orientation tag is read for one purpose: if it is not 1, pass 2 is refused (`crop_unavailable`), because the stored pixels and the coordinates Vision reports for pass 1 may then disagree. It never feeds a value, a time or a match. Benchmark images are stripped of EXIF before sending, so this only affects app uploads.

## Q30 (T09) Parser framework readings where B5 is silent

B5 says the parser finds labels, binds each to "the nearest number by box geometry" and reads the ticker, pair and fragments. The framework (`backend/src/sources/parser.ts`) reads this conservatively; a concrete source is a `SourceSpec` written only from the T03 survey.

- **Detection:** every anchor of a source must appear in pass 1 (B5 asks for 2 or more per source); a screen matching two sources is unsupported. Labels and anchors match exactly, case included. A spec whose label sits inside another label or an anchor (`CAP` in `MKT CAP`) is refused at registration.
- **Labels:** a label found more than once is ambiguous (unreadable), except that labels sharing a `row` (5M 1H 6H 24H) keep only occurrences on one line with all their row-mates, which tells a stats row from a timeframe selector. Label words are never part of a value. A label not found at all gives `absent`, which in the evidence means "label not found on screen", not "not printed".
- **Grouping:** words Vision prints with no break are one value only when they continue the line within 0.3 text heights.
- **Binding:** a value sits `below` its label (nearest row overlapping it horizontally, nearest centre; two values equally near are a tie, unreadable) or to its `right` on the same line. Every binding has a `maxGap` in label heights, measured on the survey screenshots, with no default: when the label's own value was not read, the binding takes the nearest text within `maxGap`, so a loose reach could bind an unrelated number. A value bound by two labels, or touching another text group on its line (a possible split number like `$1.2` `3M`), is unreadable.
- **Two passes:** pass 2 must bind its value at a position overlapping pass 1's, then agree on every digit, sign, suffix and notation (Q14). With no pass 2, nothing is read.
- **Subscript zeros:** a digit below 0.75× the median digit height whose centre lies below the full-size digits' median centre is a subscript digit (B5's "smaller and set lower"). Unreadable: a small digit not set lower, a digit between 0.75× and 0.9× the median height, or a symbol that is not exactly one character. A level of 0 is unreadable.
- **Ticker and quote:** read from `TICKER / QUOTE` (separator from the survey) on one line, 1–3 text groups at most one text height apart, each a plausible symbol (symbol characters with at least one letter, so `12/09` is not a pair). Unreadable: any other text within one text height of either end (the same distance a pair may span) (Vision may split `BONK` into `BON` `K`), more than one pair occurrence on screen (even the same pair twice), or passes disagreeing.
- **Fragments:** only from labels the survey names as pair or token address (Q16); base58 with `…` or `...`, or a full address; both passes must agree.
- **Header box for pass 2:** the full image width (when Vision reports no page size, the content's width padded by one median text height), and the rows from the union of every bound label, value and the pair, padded by one median text height. Full width, so a value cut at the edge in pass 1 is not cut the same way in pass 2.
- **Remaining risk, `plusOmitted`:** where a source omits `+`, a minus sign that OCR drops in both passes reads as a positive change. The survey must enable `plusOmitted` only for sources whose minus sign is reliably read, and the dev fixtures must include negative changes.
- **Acceptance tool:** `backend/test/fixture-check.ts` checks recorded dev fixtures (`scripts/ocr-dev.ts` output plus a hand-labels file per capture). Each number label carries the printed text and the value typed by hand as a plain decimal, so a wrong subscript, sign or suffix convention in a spec cannot agree with itself. A detected source without a pass 2, or with a pass 2 recorded for another header box, fails. It cannot judge rounding rules (that needs market data: T14) or tell which label bound a fragment the labeller listed.


## Q31 (T14) Calibration: what "derived by the stated rule" means here (builder's decisions and readings)

B6: "Calibration of ε and τₖ: 1.25× the largest residual on dev captures, rounded up to 0.1 pp. Defaults until then." T14: "per source"; fallback "residuals are huge for one horizon: drop that horizon for that source". The tool is `scripts/calibrate/` (`run.ts` CLI, pure maths in `residuals.ts` and `calibrate.ts`).

- **Residual (reading):** the smallest tolerance that keeps the true minute feasible under the engine's own rule (`widen` + `unitFeasible`), at each coarse-to-fine stage the engine passes through: the true day, the true hour and the true minute, reading exactly the candles `unitFeasible` reads there. The field's residual is the largest of the three, because pruning at any stage loses the minute. Tested: at one stage the residual is the acceptance boundary (both sides), and a property shows that the written tolerances keep every observed true minute feasible at all three stages; it fails when only the minute stage is used.
- **True minute (reading):** floor(T\*/60)·60, the minute containing T\*, not the best minute in [T\* − L, T\*]. The scorer counts that minute correct, and using it never makes the residual smaller, so it is the conservative choice.
- **Never below the B6 default (builder's decision, a departure from "defaults until then"):** a narrower tolerance cannot make the truth feasible more often. It can only exclude more minutes, so with few dev captures it adds risk of a confidently wrong answer and gains little.
- **One global value per field (builder's decision, a departure from "per source"):** `method.json` has one ε and one τ per horizon, and the engine does not know the source when it matches. The table is per source. The value written is the largest chosen value across sources. Wider never removes a feasible minute, so it cannot create a confidently wrong result; it can only turn DATED into SEVERAL or CAN'T DATE.
- **"Huge" (reading):** a rule value above twice the B6 default is flagged `large`. While any flag is unresolved, `--write` is refused. Resolving one means fixing the parser, or `--drop <source>:<field>`, which leaves that pair out of the global value. A drop must come with removing that field from the source's spec in the same commit, so the engine never applies the narrower global tolerance to that source's field. Only flagged pairs can be dropped.
- **Writing is refused** when nothing was observed, when a capture's manifest source differs from the detected one, or when an observation was skipped for a missing candle, unless `--allow-skips` is given after checking. Any cached result in the run is also refused: a cached bundle may come from an older method or parser. A pool whose base token is not the manifest's token stops the run as a ground-truth error.
- **Grouping:** by the manifest's `source` (the scorer's key), with the detected id recorded.
- **Rounding evidence:** observations consistent with round, truncate and floor at the true minute (intervals.ts shapes, 0 included). For changes this is weak evidence, because the truth is an achievable range. The method keeps the union unless the evidence excludes the others.
- **Record:** `docs/method.md` gets the table, the values and every observation (printed interval, truth, the three stage residuals), so the values can be recomputed from the committed file. `method.json` changes only in its two tolerance lines (its SHA-256 is part of method_version), is validated with the backend's loader before it is replaced, and is not rewritten when the values are unchanged.

## Q32 (T16) Dry-run readings

PLAN T16: "Dry run on the first 20 dev captures by capture order; the scorer reports every D5 metric, calls per check and latency"; output `benchmark/results/dryrun-<date>.csv`, "in-sample, so labelled as such". Gates: G1 part 2 "median calls per check ≤ 40; at most 2 of 20 checks at the 60-call cap"; G2 per source.

- **Selection:** the first N dev captures by corrected T\*, then capture_id; exclusions skipped. Choosing them reads the dev manifest before sending. This is never done for test (`--first`/`--dryrun` are refused for the test set before anything is read). Every dev image is hashed to find the selected ones; only those are stripped and sent.
- **Validity:** the dry run stands for the current method only when no result is cached, every result carries one method version, and that is the version the backend reports at `/health`. Otherwise no dry-run file is written and the run exits 1. The backend's result cache is keyed by image only, so a dry run needs a backend with an empty database.
- **G1 part 2:** at most ⌊n/10⌋ checks at the cap (2 of 20; never looser). A check with no call count (an error or a timeout) counts as a check at the cap, in both the median and the count, because those are the expensive checks.
- **G2:** any confidently wrong result → CUT whatever the n (T17 decides whether it is a fixable parser bug). Fewer than 8 captures → NOT PASSED (not neutral). ≥ 50% correct DATED → KEEP; 25–49% → NARROW; otherwise CUT. Server p95 ≤ 25 s is checked per source (a slow KEEP or NARROW becomes FAIL) and over all captures.
- **Outputs:** `dryrun-<IST date>.csv` carries a constant first column `sample` = "in-sample (dev set: …)", so the label travels with the file. `.md` has the gates and every D5 metric: overall and per source, each at L = 120 s and strict L = 0, plus pool identification, widths, latency and calls. Neither file is ever overwritten, because T37 compares against it. The call cap comes from `method.json`.

## Q33 (T24) The fingerprint table in the bundle

T24: "A judge can see each printed interval beside its data range". B8 lists the bundle's fields without a data range per window, and B6 says every decision is a comparison a judge can recompute from the evidence panel. Readings:

- The bundle gets `evidence`: one entry per listed window and per pool in it (every listed window, CAN'T DATE ones included), computed from minute candles already loaded (no data call). It is a field added to `afterchart-bundle-v1` before any release or receipt; the version is not changed. Results cached before it was added have no `evidence`, and the app shows no fingerprint for them.
- Each entry re-runs the matcher's own minute test (`unitFeasible`, same widening) over the window's minutes. Its ranges come only from the minutes where every checked number fits at that same minute; merged gap minutes and other pools' minutes add nothing. A change constraint without its lag candle is reported as not checked, never given a range.
- Tolerances: those the window was found with. A weaker-fit window is shown at the near-miss factor, and so is a pool that joined a DATED window through the near-miss test, which fits only there. Both are labelled.
- The app shows every interval rounded outward (never narrower than stored). Values within 10⁻¹² relative of the display grid are treated as float noise.

## Q34 (T23–T25, T31) App readings

- **"Run again live" on a sample (E: "produces a fresh result") vs the B4 cache.** B4 caches results by image SHA-256 and returns them with `cached: true` and the original analysis time. The samples are stored checks (`SAMPLE_CHECK_IDS`), so running a sample's own screenshot again on the same backend always returns the stored result. Reading, the most conservative one consistent with B4: keep the cache and add no bypass. The app says so: "This image was already checked on {date}; showing that result. NOW and AFTER are as of then." **Builder decision needed before T38:** reword the E item ("runs the sample's screenshot through the live service"), or approve a backend change (for example, re-computing NOW and AFTER for a cached result). Until then the E item can only pass as "runs live, returns the cached result, labelled".
- **Opt-in image publishing (B1 Privacy: "publishing the image is opt-in on each receipt").** A switch on the receipt screen, off by default and shown only when the app still holds the image the result came from in this session (not for samples or results opened by id). The app sends the bytes again (`image_base64`; the server keeps no images and checks the SHA-256). No new dependency: React Native's `fetch` + `FileReader` read the URI.
- **Anchoring.** The signature of a sent memo transaction is kept; "Check again" re-posts it to `/tx` and never sends a second transaction. The anchor button is never disabled by a low balance read at connect time, because pressing it reads the balance again first. The fee check also needs the fee payer to stay rent-exempt (≥ 0.00089588 devnet SOL in total) or to hold exactly the fee.
- **Receipts are offered only for stored results.** Results the server does not store (`data_timeout`, `data_unavailable`) cannot get a receipt, since `POST /v1/receipts` needs the stored check.
- **Times.** Window texts carry the year. The local time beside each window uses the phone's offset at the window's own date (daylight saving then), and every time is labelled with its offset.
- **`expo-asset`** (MERGE.md) ships with every Expo SDK app; installing it with `npx expo install` pins the SDK's version. It is not a new third-party dependency, so it is not added to B2.

## Q35 (T35) The transform set

T35: "Telegram-compressed (send to Saved Messages, save), crop with the header partly removed, 50% resize", each linked to its original's hash. Readings:

- **Tool, not data.** `scripts/transforms/run.ts` makes the set; the builder runs it on the private originals (I never do). Resize and crop are written as PNG so the named operation is the only change; Telegram copies are the builder's own and are copied byte for byte.
- **Telegram linking.** Each copy is renamed to its original's file-name stem. File names are used only to link copies in this offline tool; the app and backend never see them. A copy identical to an original (sent as a file, not a photo) is refused, as is one whose aspect ratio or 32×32 thumbnail does not match its original.
- **Crop.** One fraction for all originals, at most 0.15 of the height, chosen by the builder from the T03 survey screenshots so the cut runs through the header. The 0.15 cap is a guard against removing the whole header, not a measured value. If the sources' headers differ too much for one fraction, tell me and I will add a per-source fraction (the tool would then need each original's source, which lives in the manifest).
- **Placement.** Originals and Telegram copies outside the repo (or under `benchmark/dev/` for a trial); the output always outside the repo and never nested with the inputs, because the runner scans folders recursively.
- **No dev rehearsal of `--transforms`.** The runner accepts `--transforms` on the dev set only inside `benchmark/dev/`, which it also scans as dev originals; the tool writes outside the repo. So the transform scoring path is covered by the scorer's unit tests (`score.test.ts`), not by a dev rehearsal. A Telegram copy must look more like its own original than any other (×1.5), since screenshots of one source look alike.

## Q36 (T04, T13, T16, T29) The split moved to Dec 10 22:00 IST before registration

The Dec 10, 12:00 IST split passed with no dev captures and PROTOCOL v0 not pushed, so no protocol was registered and no capture of either set exists. The builder set new times on Dec 10, written into v0 itself:

- **Dev:** fresh captures with corrected T\* before Dec 10, 2026, 22:00 IST (16:30 UTC).
- **Test:** fresh captures with T\* in \[Dec 10, 22:00 IST, Dec 12, 18:00 IST) (\[16:30 UTC, Dec 12, 12:30 UTC)), plus older gallery screenshots.
- **v0 push:** before Dec 10, 22:00 IST (before the first test capture). **v1 with `test_hashes.txt` and `manifest_hash.txt`:** by Dec 12, 19:00 IST. **Freeze:** unchanged, Dec 13, 18:00 IST.
- **Dry run (T16):** Dec 11 morning, on the dev captures taken before 22:00 tonight.

**Not a deviation.** Registration is the push of v0 (PROTOCOL header). Nothing was registered and no capture was taken under the old times, so v0 carries the new times and RESULTS.md has nothing to list for this change. PLAN.md (D1, D4, T29) keeps its original times and is not edited; this entry and the decisions log of Dec 10 record the difference.

**Effects.** Test captures move a day later, so the hash commitment moves from Dec 12 morning to 19:00 and T35 (Telegram copies, 19:00–20:30) follows it directly. The dev set now has the rest of Dec 10 only, so the calibration (T14) and dry run (T16) get fewer hours. The runner, scorer and tools hold no split times (the manifest's `set` column decides), so no code changes.

## Q37 (T04) File-name pattern and copy method in v0

The builder gave the file name `Screenshot_20261210_182323_One UI Home.png` and "copy by USB cable". Readings:

- **Pattern:** `Screenshot_YYYYMMDD_HHMMSS_<app>.png`, local time (IST) to the second; the app name after the time is ignored. Since the name has seconds, the minutes-only branch of the cross-check is deleted, and the modified time must agree within 2 s.
- **Copy method:** "USB cable" covers both a drag-and-drop MTP copy and `adb pull -a`. The cross-check excludes every capture whose modified time is off by more than 2 s, and an MTP copy may set the modified time to the copy time, which would exclude every capture after registration. The most conservative reading is `adb pull -a`, which keeps the modified time (adb is installed with the Android SDK on this machine). It was not tested on the phone before v0; ACTIONS item 1 asks for the check on the first dev capture.

## Q38 (T04) Screenshots were JPEG; registered v0 says `.png`

Registered v0 (section 1) gives the file-name pattern `Screenshot_YYYYMMDD_HHMMSS_<app>.png`. The phone's first screenshots were JPEG: `Screenshot_20261210_183822_Chrome.jpg` (the time.is screenshot that opens session `2026-12-10-S1`) and two earlier screenshots that are not captures (`…_182323_One UI Home.jpg`, `…_182333_Gallery.jpg`).

- **Effect on ground truth: none.** T\* is read from the date and time in the name, which match the pattern exactly. The modified-time cross-check passed on the JPEG (Dec 10 below), and JPEG originals are stripped losslessly by the runner like PNGs.
- **Handling.** v0 is registered and is not edited. The builder switched the phone's screenshot format to PNG on Dec 10, after the time.is screenshot (18:38:22 IST) and before any later screenshot, so every screenshot from then on is `.png`. The deviation covers only the JPEG screenshots taken before the switch. RESULTS.md lists it under Deviations: "The registered file-name pattern ends in `.png`; screenshots taken before the switch on Dec 10, 2026 (after 18:38:22 IST) are JPEG: [the list]. T\* is read the same way." The list is the time.is screenshot and any capture taken before the switch (none so far). If no benchmark capture is JPEG, the line says so.
- **Check.** The first screenshot after the switch should be confirmed as `.png` on the phone (`adb shell ls -lt /sdcard/DCIM/Screenshots`). A later JPEG would be a capture outside the stated pattern and is listed the same way.

## Q39 (T03, T09) Survey readings: the on-screen clock, GMGN's unlabelled fields

- **The TradingView footer clock.** DexScreener's and GeckoTerminal's charts print a UTC time to the second (`13:15:52 (UTC)`), within 1 s of the screenshot's own time. B5 lists the fields extraction reads (ticker, quote, fragments, price, market cap, four changes), and the method dates a screenshot from market data. A printed clock is not among them, so it is **not read**. Reading it would be a new kind of evidence, outside PLAN, and on those two sources it would make the benchmark measure a clock reader rather than the method. **Builder decision** if you want it considered: it would need a PLAN change before v1 (Dec 12, 19:00 IST).
- **GMGN prints its ticker, market cap and address fragment without labels.** The framework binds values to printed labels only, so `gmgn.ts` reads the price and the four changes and nothing else. The pool search needs a ticker (`no_ticker` otherwise), so GMGN dates nothing until a ticker rule exists. Proposed rule, not built:
  - fragment = the one text group on screen shaped `<3+ base58>…<3+ base58>`;
  - ticker = the one group directly above the fragment's line, with its left edge within half a label height of that line's first group, shaped like a symbol.
  
  It is held until two or more further GMGN dev captures (other tokens, without `B. Curve` on the page) show the same layout, because one screenshot cannot show which positions are fixed.
- **GMGN's fragment is short.** `9c7…ump` is 6 characters, the minimum that counts (`MIN_FRAGMENT_CHARS`). If many tokens share the suffix (an assumption, for example pump.fun's), only the prefix narrows the search. A fragment can only remove candidates, never add one.
- **Anchors** `Total Tax` and `GMGN.AI` are from one screenshot. Whether both appear on every token page is checked on the recorded fixtures before `gmgn` is registered.

## Q40 (T09) A hole inside a number is unreadable

The T03 review found a wrong-value path: if OCR leaves out a subscript digit, `$0.0₅224` becomes `$0.0224`, a valid plain price 10⁴ times too high, and both passes can agree because they read the same pixels. `symbolText` (parser.ts) now returns null for any group with digits in which two consecutive characters are more than 0.25 digit heights apart. A dropped subscript leaves a hole about one subscript width wide (0.4–0.5 heights). Characters inside one printed number sit closer than that, and a false null is allowed where a wrong value is not. Recorded fixtures (T08) must show that real Vision symbol boxes of normal numbers stay within 0.25; if they do not, the rule is tightened per source, never loosened past a dropped subscript.

## Q41 (T09) Printed clocks are never read

The builder agreed (Dec 10): the TradingView footer clock (Q39) is not used. To make sure no parser reads it, `readPass` (parser.ts) treats as a clock word any word with digits on both sides of a colon (`13:15:52`, `15:52`) or with `UTC` as a token (`(UTC)`, `(UTC+1)`, `52(UTC)`). A value with a clock word on its line within 12 value heights (a split `hh mm ss (UTC)` spans about 10) is unreadable.

- **Covered:** a clock printed whole already fails the number format. A clock OCR split apart is refused while some part of it keeps its colon, or `UTC` stays on the line; a tight split also fails the isolation rule.
- **Not covered:** a clock whose colons and `UTC` are both lost. Its digits would still need to sit within a field label's `maxGap` and pass that field's format (a `$`, or a sign and `%`) to bind.
- **Cost:** other values on that line within the reach become unreadable too (false nulls, allowed).

README states the limitation.


## Q42 (T08) tesseract.js: the whitelist only vetoes; symbols, holes and anchors

Cloud Vision was replaced by tesseract.js (decisions log, Dec 10). After the review (same day) these readings hold:

- **The whitelist never supplies a reading.** Pass 2 reads the 3× header crop unrestricted. Its text is the reading used. Each number-shaped word is then checked against the crop read with the numeric whitelist, as a whole page and, if that does not confirm it, as a single word in its own box. A word is kept only when the whitelisted reading there is exactly one word with the same text; otherwise it is vetoed (no symbols, so unreadable). The first design let the whitelisted reading replace the word. The review showed why that was unsafe: when pass 1 misreads a subscript or a letter as a digit, the whitelist pushes pass 2 onto the same digit and the two passes agree on a wrong value. The veto removes that path.
- **Number-shaped:** only whitelist characters (`0-9 . , % + - − $ K M B`), with a digit and a number mark. Labels (`5m`, `24h`) and address fragments (`7xKq...3fPa`) have other letters and are never vetoed. A misreading with a stray letter (`$0.0s224`) is not number-shaped, but it does not parse either.
- **Per word, not per field:** OCR runs before any field is known. Field formats stay in the parser options.
- **Bounded time:** one whitelisted page call per pass 2, and at most 16 single-word re-reads (`MAX_REREADS`); further unconfirmed numbers are vetoed. A queued call whose check has expired is skipped. A call over 45 s is abandoned and its worker replaced.
- **No character silently lost:** a word keeps tesseract's text. Its symbols are kept only when every symbol has a box and together they spell the word, else the word has no symbols and a number in it is unreadable. Before, `$12` with a box-less `1` became `$2`.
- **Hole rule (Q40) with tesseract boxes:** tesseract's ink boxes are tighter than Vision's cells, so `1` and `.` sit farther from their neighbours. The review measured about 0.36 digit heights in Arial, so many numbers are refused (null, safe). On the survey screenshots (DexScreener, GMGN), every printed change, price and market cap the spec binds passed the rule. HOLE stays 0.25 until recorded fixtures show the recall cost; it is never loosened past a dropped subscript.
- **Words are never joined:** tesseract gives no `none` breaks, so a number split at a space is two groups. Close groups fail `isolated()`; DexScreener's centring rule refuses a half bound under a label (Q43).
- **Second review (same day):**
  - **A digit too wide for one glyph is unreadable.** On the DexScreener survey screenshot, tesseract read `$113K` as `$13K`, with one `1` box over both `1`s (25 px against about 10 px for a real `1`). No hole and no edge ink, and centred, so only pass 2 disagreed. Now a `1` wider than the median of the other digits, or another digit wider than 1.4× that median, makes the number unreadable. With no other digit, a `1` over 0.6 digit heights is.
  - **Pixels that are not fully opaque:** the image is refused, because what they show depends on the background. Phone screenshots are RGB.
  - **OCR reads at most 10 MP** (T07 memory: 380 MB peak at 10 MP fits 512 MB); larger answers 413. A pass-2 crop over it is `crop_unavailable` (null fields).
  - **Engine failures:** any failed call retires the worker, not only a timeout. A late failure of an old worker never clears a newer one. A worker-thread `error` is listened to. Each call is limited to the check's remaining time as well as 45 s.
  - **Number-shaped** also covers the other dashes `parsePrinted` reads as a minus (`– ‐ ‑ ﹣ －`).
- **Engine and model in the bundle:** not recorded there. The method tag fixes the commit, and the commit fixes `tesseract.js` 7.0.0 and the model hash (checked at startup).
- **Anchors:** see Q43.

## Q43 (T03, T09) Detection by layout; centring; pass 2 at pass 1's place; changes without a level

- **Detection (builder, Dec 10: "don't rely on logo text"):** a source is detected when every anchor label is in pass 1 and its change-label row (`rowAnchor`, 3+ one-word labels) is on one line, left to right. Anchors are labels tesseract reads exactly, never a logo. DexScreener: `PRICE USD`, `MKT CAP`, `TXNS` + `5M 1H 6H 24H`. GMGN, provisional (one screenshot, skipped for now): `Total Tax`, `Price/MC` + `5m 1h 6h 24h`. GeckoTerminal shows the same capital row, but none of DexScreener's labels.
- **A source that omits `+`:** a minus OCR drops in both passes would read as a gain. Two guards:
  - `center` (below placement): the value's centre must be within the measured tolerance of its label's centre, and a dropped minus shifts it by half its width;
  - edges: a number with ink inside its word box beyond its first or last character is unreadable.
- **Pass 2 reads the value at pass 1's place:** it no longer looks for the labels again. On the DexScreener screenshot tesseract missed the `6H` label in the 3× crop, so the row rule failed and all four changes were lost, although the values were read identically. The second reading is the one pass-2 group overlapping pass 1's value (half the smaller box), isolated and away from a clock; two groups there, or none, give no second reading (null).
- **Changes without a level (builder's question, Dec 10):** the engine finds the true window from the four changes alone, with all four checked. But the pool's first minutes have no earlier candle, so no change is checked there, and B6 keeps unchecked minutes ("missing data is never evidence"). They become a second moment: SEVERAL, never DATED, for any pool whose creation is in the searched record. With a level, those minutes are ruled out. Test: `check.test.ts`, "the four % changes alone". Not changed: dropping those minutes would date wrongly a screenshot really taken in a pool's first minutes. Options for the builder:
  - keep it (sound; changes-only checks give SEVERAL);
  - read the app's own rule for young pools from captures and check it;
  - treat those minutes like any other "unknown" minutes (CAN'T DATE `incomplete_record` instead of SEVERAL).

  This is why source #1 is DexScreener (labelled price) and not GeckoTerminal (unlabelled price).
- **Builder's decision (Dec 10):** keep the engine conservative (unchanged). One candidate rule is to be tested on dev data only, and not built until real captures show it:
  - **Hypothesis:** in a pool's first minutes the app prints the same since-launch change for every horizon longer than the pool's age.
  - **The rule it would allow:** if two printed horizons k₁ < k₂ have intervals that do not overlap, the moment is not within the pool's first k₁ minutes, so those minutes are excluded. For example, `5m` ≠ `1h` excludes exactly the first 5 minutes that make changes-only checks SEVERAL.
  - **Test (dev set only), for each DexScreener dev capture whose pool was younger than 24 h at T\*:**
    - compute, from CoinGecko minute candles, the since-launch change (the price at T\* against the first candle's open) and each horizon's own change;
    - record which one each printed horizon longer than the pool's age matches, within the printed interval.
  - **The rule is proposed only if:**
    - every such horizon matches the since-launch change;
    - none matches a different reference;
    - at least one capture is younger than 1 h.

    Otherwise it is recorded here as not shown.
  - **Findings:** [PENDING: pool ages and candles from CoinGecko for the 11 dev captures of Dec 10 (session S1, 19:55–19:59 IST). The screens alone cannot show a pool's age; every capture prints different 6h and 24h values, so none was under 6 h old if the hypothesis holds].
    - **Second batch (S1-12..18, 20:05–20:07 IST):** one screen fits the pattern. On S1-18 (bsc, `Bake`), 6h and 24h both print `4.08%` while 5m prints `-15.48%` and 1h `-81.18%`. That is what a pool between 1 h and 6 h old would show if both longer horizons fall back to the since-launch change. It is one screen, and equal values can also happen by chance, so it is evidence to check, not a finding. The other six print different 6h and 24h values. S1-15 prints `0%` for 5m, 1h and 6h, which means no price change in those windows, not a young pool, since its 24h is `4.94%`.
    - **Third batch (S1-19..26, 20:10–20:12 IST):** four more screens fit the pattern:
      - S1-21 (solana, `2027`): 6h and 24h both `11.78%`; 1h `-5.64%`.
      - S1-22 (solana, `Snowball`): 6h and 24h both `-88.59%`; 1h `-81.62%`.
      - S1-23 (solana, `Debtdog`): 6h and 24h both `-89.09%`; 1h `-9.35%`.
      - S1-25 (bsc, `Asian Lives Matter`): 1h, 6h and 24h all `8.19%`; 5m `3.89%`. If the pattern holds, that pool was under 1 h old, which would meet the plan's "at least one capture younger than 1 h" condition.
      
      The other four print a different value for every horizon.
    - **Test run (Dec 10, 23:3x IST, dev data only).** Pool creation times are from the pool check. Minute candles come through `coingecko.ts`. The since-launch change is the close of T\*'s minute against the open of the pool's first candle with volume. A horizon's own change is the close at T\* against the close at T\* − horizon.

      | Capture | Age at T\* | Printed for horizons older than the pool | Since-launch (candles) | Printed 5m / 1h vs own |
      | --- | --- | --- | --- | --- |
      | S1-25 (bsc) | 16 min | 1h = 6h = 24h = 8.19 | 24.35 | 5m 3.89 vs 24.32 |
      | S1-22 | 2 h 38 min | 6h = 24h = −88.59 | −89.30 | 1h −81.62 vs −82.16 |
      | S1-18 (bsc) | 3 h 32 min | 6h = 24h = 4.08 | 3.86 | 1h −81.18 vs −81.10 |
      | S1-21 | 4 h 46 min | 6h = 24h = 11.78 | 11.80 | 1h −5.64 vs −5.63 |
      | S1-23 | 5 h 58 min | 6h = 24h = −89.09 | −89.14 | 1h −9.35 vs −9.71 |
      | S1-05 (control) | 6 h 41 min | 24h = 1251 | 1239.52 | 6h 319 vs 315.30 |
      | S1-26 (control) | 7 h 18 min | 24h = 17.20 | 9.10 | 6h 4.78 vs 2.62 |

    - **Findings:**
      1. **Equality: shown on every young pool, with no counterexample.** On all 5 pools younger than a printed horizon, every horizon longer than the pool's age prints the same value, and the shorter ones do not. That includes S1-25: 1h, 6h and 24h are equal at 16 minutes old, while 5m differs. The two controls, older than 6 h but younger than 24 h, print different 6h and 24h values. This is the builder's rule in its own terms: if two printed horizons do not overlap, the moment is not within the shorter horizon's first minutes of the pool. No dev capture contradicts it.
      2. **The reference is not the since-launch change from CoinGecko's candles, at least not exactly.** The repeated value is within 0.05 pp of it on S1-21 and S1-23, but 0.22 pp off on S1-18 and 0.71 pp on S1-22. On S1-25 it is 16 pp off (8.19 against 24.35), and so is that capture's 5m change (3.89 against 24.32). On the control S1-26, the 24h value (older than the pool) is 17.20 against 9.10. So my plan's condition ("every such horizon matches the since-launch change within the printed interval") is **not met**. DexScreener's start price is not CoinGecko's first candle: perhaps its own first trade, or another pool of the token.
      3. **Sample:** 5 young pools, one under 1 h old. That's small.
    - **Status: PROPOSED, awaiting the builder's decision.** The rule as the builder framed it needs only finding 1 (equality), not finding 2. Proposed form: when two printed horizons h₁ < h₂ have non-overlapping intervals, exclude moments within h₁ of the pool's creation (`pool_created_at`). It never uses the repeated value as a level, so finding 2 does not affect it. **The engine is unchanged** until the builder decides.
    - **Side finding for T14:** printed short horizons and candle-derived ones differ by more than the printed interval even on older pools: S1-26's 5m is −23.51 against −19.03, and S1-05's 1h is −1.88 against −3.67. The calibration will measure this on all in-scope dev captures.
- **Dev captures, Dec 10 (11 DexScreener `Info`-tab captures, 9 pools; `benchmark/dev/manifest.csv`):**
  - **Detection:** tesseract misreads small grey labels (`1H` as `TH` or `H`, `5M` as `SY` or not at all; `MKT CAP` missed on 3 of 9). So:
    - detection needs `PRICE USD` and `TXNS` (read on every capture) plus 3 or more of the row's labels in order on one line (`ROW_MIN`);
    - a row label binds when 2 or more other labels of its row share its line. A misread label then loses only its own value, and a timeframe selector (2 labels) never binds.
  - **Decimals:** DexScreener prints 0 places from 100% up (`319%`, `1,023%`) and 2 below (`2.53%`, `0.07%`). The changes allow thousands commas, and any other decimal count is unreadable (`decimals`), so `1,023%` misread as `1.023%` is refused.
  - **Result, production two-pass OCR + the DexScreener spec, against hand labels:** all 11 detected.

    | Field | Correct | Null | Wrong |
    | --- | --- | --- | --- |
    | Price | 11 | 0 | 0 |
    | Market cap | 8 | 3 | 0 |
    | 5m | 8 | 3 | 0 |
    | 1h | 6 | 5 | 0 |
    | 6h | 11 | 0 | 0 |
    | 24h | 11 | 0 | 0 |

    **Wrong values: 0.** Each capture has at least 3 constraints (price, 6h, 24h).
  - **Ticker: not on screen in 10 of 11.** The token's banner pushes the `TICKER / QUOTE` line above the visible area; only the name shows (`HOLD Act`, `Quantum Pepe`). In the one capture that shows it, the copy icon and the icons after the quote make the pair rule refuse it. Without a ticker the pool search cannot run (`no_ticker`). This blocks DexScreener; options are in the decisions log.
  - **Subscript convention (Q15):** DexScreener's quote-price box prints `0.0₅8559 SOL` beside `$0.0005158`, and `0.0₅3847 SOL` beside `$0.0002318`. Both give SOL ≈ $60.3 under `total` (every zero after the point), the same as the plain `$0.001999` / `0.00003314 SOL` of the survey. So DexScreener's subscript counts every zero. The USD price box printed plain decimals on all 11.
  - **Quote tokens:** 3 of the 11 pools quote WBTC, not SOL.

## Q44 (T09) DexScreener's ticker past the copy icon; registration

- **Builder's decision (Dec 10):** the fix for the ticker is the capture view (PROTOCOL v1: `Info` tab, not scrolled, pair line on screen). The parser must still read the pair line past DexScreener's icons, with null-not-guess.
- **What OCR reads (S1-01, the one dev capture with the pair line visible):**
  - pass 1: `TWO` `[©` `/` `SOL` `¢` `#1` `#10`;
  - pass 2 (3× crop): `TWO` `©` `/` `SOL` `0` `#1` `#10`.

  The copy icon is `[©` or `©`. The trending flame is `¢` or `0`, and the rank `#1` follows it. `#10` is OCR's reading of the boost badge `⚡10`; it is not a rank.
- **Rule (`pair.icons`, DexScreener only):**
  - Exactly one icon between a ticker-shaped word and `/` is set aside. The icon is 1–2 of the bracket and symbol glyphs icons are read as (`[ ] ( ) { } | © ® ¢`): no letter, digit, letter-like symbol (`Ⓘ`) or other punctuation (`!` `.` may be a letter split off). It is no wider than it is tall, with each gap within the ticker's height.
  - After the quote, an icon glyph does not count as touching text. Neither does a single non-letter character directly followed by a rank `#<digits>` (the flame). A letter there may be the quote's last letter split off (`USD` `C`), so it still refuses the pair. The rank's own text is taken from the OCR words, because its small digits make the group text null.
  - Everything else still refuses the pair:
    - two glyphs before `/`;
    - an icon read with a letter or digit (`[O`, `©1`);
    - an over-wide glyph;
    - letters touching the quote or the ticker;
    - pass 2 disagreeing.

  Tests: `test/dexscreener.test.ts` (S1-01 geometry); the recorded fixture of S1-01 reads `TWO / SOL` in both passes.
- **OCR words are trimmed:** tesseract returned `" -89.09%"` with a leading space on S1-23. `ocr.ts` trims each word (a word has no whitespace) and drops blank ones.
- **Registration:** DexScreener is now in `SPECS`. Its PLACEHOLDER(T09) conditions are met:
  - recorded fixtures exist for all 26 dev captures, with hand labels;
  - the fixture check passes with **zero wrong values**: 24 of 26 detected, 105 of the 156 printed numbers read;
  - the ticker is read where the pair line is on screen.

  Subscript USD prices (`$0.0₄4065`) are still refused: OCR reads the subscript as `,` or merges it, so they stay null rather than guessed.

## Q45 (T09, T12) Solana only: `unsupported_chain`

- **Builder's decision (Dec 10):** scope is Solana only. Non-Solana dev rows are kept for OCR and parser checks but excluded from calibration and dating. A non-Solana screenshot ends as CAN'T DATE "unsupported chain".
- **How the chain is known:** DexScreener prints the chain on the line under the pair (`Solana > PumpSwap`). The spec option `chainLine: { separator: '>' }` reads the word just left of the first `>` on the line directly under the pair line (within one pair height), no further than one name height away. It must be a plain word (a letter first, then letters or digits, at most 32 characters) **and on DexScreener's list of chain names** (`dexscreener.ts`). Both passes run the same engine, so they can misread the same way twice; any unlisted word is unreadable, never a chain. Both passes must agree (case aside), and the header crop includes the line. On S1-01 both passes read `Solana`.
- **Rule (`check.ts`):** a chain **read** and not `solana` gives `unsupported_chain`, before any data call. An unread or absent chain is never a reason to refuse; the check goes on to the Solana pool search as before. The pair line, and so the chain line, is on screen in the PROTOCOL v1 capture view (draft).
- **Not used as a signal:** the quote token in the `PRICE` box (`WBNB`, `ETH`, `HYPE`, `USDT`). Stablecoins and wrapped tokens exist on several chains, so a quote is a guess about the chain, not a reading of it.
- **Dev rows:** the 9 non-Solana rows (robinhood 3, bsc 4, elysium 2) carry `excluded: out of scope: chain (...)` in `notes`. The calibration and the dry-run subset skip `excluded:` rows, and the scorer leaves them out. A full dev run still sends them, but they are not scored (Q22). Their OCR fixtures stay in the fixture check.
- **App:** "This chart is from a pool on another chain. Afterchart dates Solana pools only." Next step: "Share a screenshot of a Solana token page."

## Q46 (T10, T11) Candidate narrowing: quote filter, 30 candidates, stage 0 before the cap of 5

- **Builder's decision (Dec 10, late evening):**
  1. Reject a market-cap pre-filter. It would compare with today's market cap, which is unsound for older screenshots.
  2. Accept a quote filter when both OCR passes agree on the quote symbol.
  3. `max_candidates` 30. Stage 0 (day candles) runs on all of them before the cap of 5. More than 30 after the quote filter, with no address fragment, is CAN'T DATE "too many tokens with this ticker".
  4. Raise the per-check call cap only as far as this needs; keep the 400/min bucket.
  5. A readable Pair-address fragment takes priority over the ticker search.
- **Why (from the dev run):** S1-01 (`TWO / SOL`) ended as `too_many_tokens`: 27 same-ticker pools against a cap of 5. A cap counted before any data lets the number of look-alike tokens, not the evidence, decide.
- **As built:**
  - **Quote filter (`candidates.ts`):** applies only when the extraction's `quote_symbol` has status `read` (both passes agree). Pools of the ticker with another quote are rejected as `quote_mismatch` (app: "paired with a different quote than the one on screen"). If none is left, the result is `no_pools_for_pair` (new CandidateReason). Quote symbols are compared with the same normalisation as tickers (NFKC, `$`, case).
  - **Fragments first:** a full address on screen is searched first (one call). If that finds no pool of the ticker that matches the fragments, the ticker search runs as before. When any informative fragment is used, the quote filter is **not** applied, because the address names the pool outright and a quote filter could only remove that pool.
  - **Stage 0 on every candidate (`match.ts`):** day candles for all candidates (at most 6 calls at a time; the 400/min bucket still paces them). A pool with no day feasible **at doubled tolerances** is `ruled_out`, and nothing finer is fetched for it. Doubled, not configured, because the near-miss test searches at doubled tolerances; a pool ruled out at the configured tolerances could still hold a weaker-fit window.
  - **The cap of 5 (`max_feasible_pools`):** counts pools that pass stage 0 **plus pools with no record at all**. A pool without a record may hide a match, and it already blocks DATED (`incomplete_record`).
  - **More than 5 counted:** CAN'T DATE `too_many_tokens`, or `too_many_pools` when they all belong to one token, before any hour call. I read "SEVERAL MOMENTS or CAN'T DATE as now" as "the same answer as a cap overrun today": a cap overrun is CAN'T DATE. SEVERAL MOMENTS still comes from the later stages when 2–5 windows remain.
  - **Call cap: 60 → 88.**
    - **Before:** up to 3 searches + 5 day calls = 8 calls.
    - **Now:** up to 6 searches (address + 5 ticker pages) + 30 day calls = 36 calls, so 28 more.
    - The headroom for hours, minutes, the near-miss test and AFTER stays at 52.
    - The 400/min bucket is unchanged. A check that reaches 30 candidates uses about 36 calls before stage 1, so fewer such checks fit in a minute.
- **Paging (review fix):** the ticker search pages on while pages are full, up to `MAX_SEARCH_PAGES` = 5. It stops as soon as more than 30 pools remain after the filters (`too_many_tokens`; the count is known). Five full pages without that answer leave the count unknown, which is also `too_many_tokens`. Without paging, two full pages (40 rows, other symbols included) would have refused before the cap of 30 could apply.
  - **Probe, Dec 10 (output not saved):** `TWO` pages 1–6 were all full, with 13, 9, 10, 10, 8 and 10 `TWO/SOL` pools. S1-01 therefore stops on page 3 (32 > 30). The true pool ranked first on page 1, but rank is not evidence.
- **Address search:** a full address is searched first. Its result stands only on a page that is not full; a full page is merged with the ticker pages, so the pools of a token with 20 or more pools are not cut off. A prefix…suffix fragment cannot be searched; it filters the ticker pages (up to 5). That is the limit of decision item 5.
- **Trace statuses:** `not_reached` (the check ended before the pool's day candles arrived), `ruled_out`, `days_only` (passed stage 0, but not searched further), `searched`, `too_many_hours`, `no_data`.
- **Builder (Dec 11):** approved; the reading of ">5 feasible" is correct.
- **Evidence that stage 0 is safe (`test/stage0.dev.test.ts`):** the true pool's day candles were recorded (`scripts/record-stage0.ts`, through coingecko.ts) for the 17 in-scope dev captures with OCR fixtures. In 15 of them, the constraints parsed from the recorded OCR (2–5 numbers) keep T*'s day feasible, at doubled and also at configured tolerances. The other two never reach the check: S1-20's pool returns no day candles (kept as `no_data`), and S1-26's source is not detected. This is in-sample and the pools are young (1–4 days of history), so stage 0 has little to discriminate on here. Its value against look-alike tokens is not measured on dev.

## Q47 (T11) Searching days after a pool's last trade: coverage against an edge-case risk (PROPOSED, awaiting the builder)

**Today (committed behaviour):** stage 0 searches only days with a day candle. Days after a pool's last indexed trade are not searched.

**Residual risk.** The true moment can fall after the last *indexed* trade in two ways:
- **(a) Just after 00:00 UTC.** The screenshot was taken in the first minutes after 00:00 UTC, before the day's first trade was indexed.
- **(b) A frozen pool.** The pool had no trades at all, so every printed change is 0.00 %.

In (a), the printed m5 or h1 change implies trades just before T\*, which were on the previous day. In (b), the frozen price already shows in the last day with data. Either way the true day is not searched, so the answer is `no_match`, or a window on an earlier day that fits all the numbers. That window would be a wrong DATED. Both cases are narrow, and neither appears in the dev set.

**Options:**
1. **Keep today's behaviour** and document (a) and (b) as known limits.
2. **Search those days as unknown, for every pool.** Sound, but any quiet decoy pool of the same ticker then blocks every check (SEVERAL or `incomplete_record`). Measured on the design, not on dev: it would remove most DATED results for common tickers.
3. **Search them as unknown only for the pool a DATED answer would name,** after the match:
   - If that pool's own tail could hold the moment, downgrade to SEVERAL.
   - Decoys are judged on their record.
   - This closes (a) for the named pool at little coverage cost. It adds one rule to `match.ts` before the freeze.
4. **Refuse when every printed change is 0.00 %** (`too_few_constraints`, because 0 % changes carry little information). This closes (b).

**Recommendation:** 3 + 4. Not built; awaiting the builder.
