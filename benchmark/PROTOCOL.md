# Afterchart accuracy benchmark: pre-registered protocol

**Version v0.** Its registration time is the time GitHub records for the push of the first commit in which this file has no PENDING markers. The protocol is filed in three steps:

| Version | Due (IST) | Adds |
| --- | --- | --- |
| v0 (this file) | Dec 10, 2026, before 22:00 (before the first test capture) | Ground-truth definition, correctness rule, capture procedure, token selection, dev/test split |
| v1 | Dec 12, 2026, by 19:00 | Supported sources and anchors, candidate-pool policy, result states and reason codes, metrics, failure treatment, scorer and its SHA-256, `test_hashes.txt` (test originals), `manifest_hash.txt` |
| Freeze addendum | Dec 13, 2026, by 18:00 | Tag `method-v1.0.0`, its commit, the SHA-256 of `config/method.json`, the deployed `/health` output |

v1 and the addendum may add to v0 but may not change the ground-truth definition (section 1), the correctness rule (section 2), the selection rule (section 4, except where marked "planned") or the split rule (section 5). Any departure from this protocol is listed under "Deviations" in `RESULTS.md`.

The benchmark answers one question: given a real screenshot from a supported app, how often is Afterchart confidently wrong, how often is it right, and how often does it decline?

## 1. Ground truth

Each capture has two true values, recorded without reference to Afterchart's output.

A **capture** is a screenshot taken in a recorded session under section 3, or an older gallery screenshot admitted under section 4, and entered in the manifest. Screenshots taken for app testing outside a recorded session are not captures.

**Time truth T\*.** The moment the screenshot was taken, in UTC, to the second.

- T\* is read from the Android screenshot file name, which encodes local time (IST, UTC+5:30), and converted to UTC.
- File-name pattern on the capture phone: `Screenshot_YYYYMMDD_HHMMSS_<app>.png`, for example `Screenshot_20261210_182323_One UI Home.png`. Date and time to the second are local time (IST); the text after the time is the name of the app on screen and is not used. T\* is the date and time in the name, converted to UTC (here 2026-12-10T12:53:23Z).
- Cross-check with the file's modified time: it must agree with the file name within 2 s. A capture failing its cross-check is excluded. Exclusions are counted and reported.
- Clock correction (fresh captures): each session starts with a screenshot of time.is. The session offset is phone clock minus time.is, in seconds: a phone that time.is reports as "ahead by X s" has offset +X. If the offset's absolute value is above 2 s, T\* for every capture in that session is corrected to T\* − offset.
- Older gallery screenshots have no session calibration; their T\* is not corrected.

**Pool truth.** The network, pool (pair) address and token address of the chart in the screenshot.

- Fresh captures: copied from the same app page immediately after the screenshot is taken.
- Older gallery screenshots: labelled from the visible ticker and address on the day they are added (section 4).
- Each pool must resolve through CoinGecko `onchain/networks/{network}/pools/multi/{addresses}` on the day it is recorded. A capture whose pool does not resolve is excluded before the run and listed.

## 2. Correctness rule

A returned window W = \[*a*, *b*\] is given in UTC minute starts, so it covers \[*a*, *b* + 60 s).

L is the scorer's display-lag allowance, fixed here at **120 s**. It applies only to scoring and does not constrain any setting in the method's configuration.

A listed result is **correct** when both hold:

1. it names the true pool (or the true token, where the pool is genuinely unknown), and
2. \[*a*, *b* + 60 s) overlaps \[T\* − L, T\*\].

A strict variant with L = 0 is also reported.

Each case falls into exactly one category:

| Category | Meaning |
| --- | --- |
| DATED-correct | State DATED, and the window is correct |
| Confidently wrong (CW) | State DATED, and (the window misses T\*, or the pool or token is wrong) |
| SEVERAL-containing | State SEVERAL MOMENTS, and one listed window is correct |
| SEVERAL-missing | State SEVERAL MOMENTS, and no listed window is correct (reported, not counted as CW) |
| CAN'T DATE | Afterchart declined, with a reason |
| ERROR | Crash or timeout, reported separately, never counted as a decline |

N is the number of independent test captures after the exclusions pre-registered in sections 1 and 4. The headline figure is "Confidently wrong: X of N".

## 3. Capture procedure

**Device.**

- One capture phone, with automatic date and time from the network on, and the time zone set to IST.
- A time.is screenshot starts every capture session (section 1).

**For each capture.**

1. Open the chart page of the selected token (section 4) in the supported app.
2. Take a screenshot with the phone's own screenshot function.
3. Immediately copy the pair or pool address from the same page, with the token address and network, into the manifest.

**Transfer and integrity.**

- Originals are copied off the phone by USB cable, never through a chat app, which recompresses images. Copy method: `adb pull -a <file on the phone> <folder>` over the USB cable, which keeps the file's modified time for the cross-check in section 1. A drag-and-drop (MTP) copy is not used.
- SHA-256 of each original is computed on arrival and never changes afterwards.

**Manifest.** One row per capture, with the columns in `benchmark/manifest_template.csv`:

| Column | Content |
| --- | --- |
| `capture_id` | `<session_id>-NN`, numbered in capture order (gallery: in order of time taken) |
| `file_name` | Original file name on the phone |
| `sha256` | SHA-256 of the original file, lowercase hex |
| `t_star_utc` | T\* after any clock correction (section 1), in ISO 8601 UTC, to the second (`2026-12-08T16:45:30Z`) |
| `source` | Supported app the screenshot was taken in |
| `network` | CoinGecko network id (`solana`) |
| `pool_address` | Pool truth |
| `token_address` | Token truth |
| `session_id` | `YYYY-MM-DD-S<n>` (IST date) for fresh captures; `gallery` for older gallery screenshots |
| `clock_offset_s` | Session offset, phone minus time.is, signed, in seconds; empty for `gallery` |
| `set` | `dev` or `test`, from the split rule in section 5 |
| `category` | `fresh` or `gallery` |
| `notes` | List view used and skips; an exclusion (sections 1 and 4) starts with `excluded:` followed by its reason |

**Isolation of the answers from the method.**

- Afterchart's app and backend never read file names, EXIF or file timestamps. A unit test feeds the same pixels with different file names and metadata and requires identical output.
- The benchmark runner renames each test image to a random UUID, strips metadata losslessly, and sends only the image bytes to the deployed checking service.
- The scorer reads the manifest only after every result has been written.
- Until the frozen run, the test images, their derived copies and the test manifest are kept outside the code repository folder, so that no script or coding assistant working in the repository can read them. Before the run, only the SHA-256 hashes of the test originals and of the test manifest are published (in v1).

## 4. Token selection

Selection is systematic, so that no one picks easy tokens.

**Fresh captures.** At the start of each session, for each supported source:

- open the source's trending list and its new-pairs list as they appear by default, with the network filter set to Solana, and record the view used in `notes`;
- capture the tokens at positions 1–5 of the trending list, then positions 1–5 of the new-pairs list;
- take them in order, without skipping, whatever they look like;
- if a page fails to load, record the skip and its reason in `notes`.

**Older gallery screenshots.** Every screenshot from a supported source taken before Dec 1, 2026 that already exists on the capture phone is included, with no selection, capped at the 20 most recent.

- Pool truth is labelled after the fact from the visible ticker and address.
- If the token cannot be determined beyond doubt, the capture is excluded before the run and the exclusion is listed.
- Time truth still comes from the file name, as in section 1.

**Hard cases stay in.** Ambiguous and unreadable screenshots that arise from this selection are never removed.

**Planned (not part of the locked selection rule).**

- Target counts: 40 or more fresh test captures across sessions from Dec 10 (after 22:00 IST), Dec 11 and Dec 12 (before 18:00 IST), and 10–20 older gallery screenshots.
- Derived copies of each test original: a Telegram-compressed copy, a copy with the header partly cropped, and a 50% resized copy. Each derived copy is linked to its original's hash. Derived copies are reported in separate tables and never count toward N.

## 5. Development and test split

The split is by time only, using T\* after clock correction.

| Set | Membership | Use |
| --- | --- | --- |
| Dev | Every **fresh** capture with T\* before **Dec 10, 2026, 22:00 IST** (Dec 10, 16:30 UTC) | Used freely for debugging and calibration, and for the Dec 11 dry run, which is reported as in-sample |
| Test | Every fresh capture with T\* in **\[Dec 10, 2026, 22:00 IST, Dec 12, 2026, 18:00 IST)** (\[Dec 10, 16:30 UTC, Dec 12, 12:30 UTC)), plus all older gallery screenshots | The headline numbers |

- No capture session spans Dec 10, 2026, 22:00 IST. Each capture's set follows its corrected T\*.
- Fresh captures after the test cutoff are not part of the benchmark.
- Afterchart's engine is never run on a test image before the frozen run.
- The frozen run uses the code, `config/method.json` and the deployed backend at tag `method-v1.0.0`. It is run once. A crash mid-run is resumed for the remaining images only, and the interruption is logged.
- After the run, the test originals and the test manifest are published, and their hashes must equal the ones committed in v1.
