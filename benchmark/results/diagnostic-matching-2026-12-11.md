# Matching-only diagnostic, 2026-12-11 (dev, in-sample; not a G2 measurement)

Pool identification skipped: each capture is matched against the manifest's true pool only, with the committed method (`untagged+config.2d9885d3b918`), using the numbers the DexScreener parser reads from the recorded OCR (both passes agreeing). Scored with the benchmark's rule (`score.ts` categorize, L = 120 s). Analysis time 2026-12-11T18:31:51.000Z, about two days after the captures.

**Run:** 15 of 17 in-scope captures. DATED-correct 3; confidently wrong (CW) 0; SEVERAL containing T* 3; SEVERAL missing T* 0; CAN'T DATE 9.

| Capture | Numbers used | State | Reason | Windows (UTC) | Category | Calls |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-10-S1-01 | 5: price, m5, h1, h6, h24 | DATED | — | 14:24–14:26 | DATED-correct | 5 |
| 2026-12-10-S1-02 | 4: price, m5, h6, h24 | SEVERAL | — | 14:23–14:30, 15:09–15:12, 15:17–15:18 | SEVERAL-containing | 5 |
| 2026-12-10-S1-03 | 3: price, h6, h24 | CANT_DATE | too_many_moments | 02:54–02:57, 04:47–04:49, 11:07–11:08, 13:31–13:36, 13:55–14:07, 14:10–14:11, 14:15–14:27, 14:36–14:37, 14:58–15:00 | CANT_DATE | 6 |
| 2026-12-10-S1-04 | 5: price, m5, h1, h6, h24 | DATED | — | 14:23–14:29 | DATED-correct | 7 |
| 2026-12-10-S1-05 | 5: price, m5, h1, h6, h24 | DATED | — | 14:25–14:28 | DATED-correct | 5 |
| 2026-12-10-S1-06 | 4: price, m5, h6, h24 | SEVERAL | — | 14:26–14:29, 13:51–13:52, 15:09–15:14, 15:17–15:19 | SEVERAL-containing | 5 |
| 2026-12-10-S1-07 | 4: price, m5, h6, h24 | CANT_DATE | too_many_moments | 02:55–02:56, 04:51–04:52, 12:01–12:02, 12:20–12:21, 12:25–12:27, 12:29–12:30, 13:29–13:30, 14:10–14:13, 14:27–14:29, 14:37–14:38 | CANT_DATE | 6 |
| 2026-12-10-S1-08 | 4: price, m5, h6, h24 | CANT_DATE | too_many_moments | 01:02–01:06, 01:31–01:32, 01:46–01:50, 01:52–01:53, 06:58–07:00, 07:04–07:05, 07:31–07:33, 07:35–07:38, 07:40–07:41, 12:13–12:14, 12:36–12:41, 12:43–12:44, 13:44–13:47, 13:54–13:55, 14:04–14:09, 14:11–14:25, 14:28–14:33, 14:37–14:39, 14:44–14:53, 14:56–14:59, 15:03–15:17, 15:25–15:26, 16:07–16:08 | CANT_DATE | 8 |
| 2026-12-10-S1-09 | 4: price, h1, h6, h24 | CANT_DATE | too_many_moments | 04:51–04:56, 05:03–05:06, 05:39–05:41, 05:44–05:45, 14:27–14:31, 14:35–14:37, 14:40–14:42 | CANT_DATE | 6 |
| 2026-12-10-S1-10 | 5: price, m5, h1, h6, h24 | SEVERAL | — | 13:10–13:11, 13:47–13:48, 14:21–14:31, 15:11–15:15, 19:35–19:36 | SEVERAL-containing | 6 |
| 2026-12-10-S1-11 | 4: price, h1, h6, h24 | CANT_DATE | too_many_moments | 00:02–00:04, 00:16–00:18, 00:51–00:58, 01:15–01:17, 13:20–13:33, 14:27–14:42, 18:20–18:21 | CANT_DATE | 7 |
| 2026-12-10-S1-17 | 4: price, h1, h6, h24 | CANT_DATE | too_many_moments | 00:02–00:04, 00:16–00:18, 00:51–00:58, 01:15–01:17, 13:27–13:33, 14:27–14:42, 18:20–18:21 | CANT_DATE | 7 |
| 2026-12-10-S1-20 | 3: m5, h6, h24 | CANT_DATE | no_record | — | CANT_DATE | 2 |
| 2026-12-10-S1-21 | 2: price, h24 | — | below min_constraints (3) | — | not run | 0 |
| 2026-12-10-S1-22 | 3: m5, h6, h24 | CANT_DATE | too_many_moments | 12:03–12:10, 12:13–12:15, 12:18–12:19, 12:23–12:26, 12:36–12:54, 12:58–13:01, 13:06–13:08, 13:11–13:20, 13:23–13:24, 13:37–13:40, 13:44–13:45, 13:50–13:53, 13:55–13:56, 14:00–14:07, 14:11–14:15, 14:17–14:21, 14:24–14:27, 14:29–14:30, 14:37–14:50, 15:49–15:50, 15:54–15:55, 19:58–19:59, 20:03–20:04, 18:00–18:32 | CANT_DATE | 8 |
| 2026-12-10-S1-23 | 3: m5, h1, h24 | CANT_DATE | incomplete_record | — | CANT_DATE | 4 |
| 2026-12-10-S1-26 | — | — | no source detected in the recorded OCR | — | not run | 0 |
**Does the true moment appear among the windows?** In 13 of 13 runs that listed windows, at least one window contains T\* (the same rule, L = 120 s; checked from this table against the manifest). The 8 `too_many_moments` refusals list 7–24 windows, all including the true one: the numbers fit too many moments in these young, volatile pools, so the method declines rather than pick.

**Calls with the pool known:** 2–8 per check (match and stage calls only; a real check adds up to 6 searches and up to 30 day calls).

**Not run:** S1-21 (2 numbers, below `min_constraints`), S1-26 (no source detected).
