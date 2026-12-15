# Afterchart demo video: script

**Length:** 2:50 (hard limit 3:00). **Pace:** about 150 words a minute, calm and certain, never hyped. The narration below is about 420 words.

**Rules (PLAN.md F):**
- No title card before 0:06.
- No music under narration. The launch film's own scenes carry no audio.
- Every number on screen is real.
- Wording describes the record, never people.

**Two versions.** Use **A** if you capture a real DATED screenshot before recording. Use **B** with the GLOOSH result you already have. Lines that differ are marked A / B.

**Sources for each scene:**
- `REC` is a phone screen recording.
- `FILM` is a scene from `D:\afterchart-video\out\film\when-master-clean.mp4` (the launch film with no subtitles and no sound), with its timestamps.
- `[ ]` is a real value to fill in before recording.

---

## 0:00–0:08 · The hook
**Screen (REC):** a chat (Telegram or X) with the DexScreener screenshot posted in it. Long-press, Share, Afterchart.
**Caption:** `Screenshot taken [10:05:58 UTC] (phone's file name)`

> "This screenshot says GLOOSH is up two thousand nine hundred percent.
> Up since *when*?"

*Why it works:* a judge sees a problem they recognise in five seconds, and the share gesture shows a native Android flow.

## 0:08–0:22 · The answer
**Screen (REC):** the checking stages, then the result screen.

> A: "Afterchart reads the numbers on the screen and finds the minute they were true: **[Dec 14, 10:02 to 10:06 UTC]**. The real capture time is inside it."
>
> B: "Afterchart reads the numbers on the screen and finds every moment they were true. Here, three moments fit, and one of them, ten-oh-two to ten-oh-six UTC, contains the real capture time."

**Caption:** the true capture time beside the window, both on screen at once.

## 0:22–0:32 · What happened after *(A only; in B, give these 10 s to the method)*
**Screen (REC):** scroll to the chart, the THEN / NOW / Since strip, and the AFTER rows.

> "And it shows what happened next: the price then, the price now, and the biggest move after."

## 0:32–1:00 · How it knows (the CoinGecko part)
**Screen (FILM):**
- 0:22–0:27, "It reads the numbers": the boxes light up on the real screenshot.
- 0:27–0:32, "A rounded number is a range": the printed values become ranges.
- 0:33–0:46, "Matched against CoinGecko history": the archive narrows day, hour, minute until three drawers are left.

> "No AI guessing. Open-source text recognition reads every number twice, and both readings must agree.
> Each printed number becomes an interval, because a rounded price is a range, not a point.
> Then it searches every pool with that ticker in CoinGecko's on-chain API, and narrows it down: day, then hour, then minute, until only the moments where *every* number fits are left.
> This check took **eight** CoinGecko calls."

*Why it works:* this is the CoinGecko judges' criterion. It names the on-chain pool OHLCV endpoints and shows the depth of use, not a price-ticker wrapper.

## 1:00–1:15 · It refuses to guess
**Screen:** FILM 0:47–0:52 (the three drawers slide out: several moments, none picked), then REC of the BCAT check giving CAN'T DATE.

> "There are only three answers: dated, several moments, or can't date. And it always says why.
> This one: several tokens are called BCAT, so it won't pick one. A wrong date is worse than no date."

## 1:15–1:50 · Solana: the receipt (the Solana Mobile part)
**Screen (REC):** Create receipt, Connect (Mobile Wallet Adapter), the wallet's sign prompt, Anchor on Solana, the wallet's confirm prompt, the explorer showing the memo (devnet), back to the receipt page.
**Caption:** `Solana devnet · memo [tx signature, first 8 characters]`

**Device note (Dec 14):** the recording phone is a Samsung Galaxy A15, not a Seeker. There is no Seed Vault and no Genesis Token on it, so don't say or show either. Name the wallet app that actually signs (an MWA wallet such as Phantom or Solflare). Use the Seed Vault wording below only if the recording is redone on a Seeker.

> "Any result can become a receipt. The whole evidence bundle is hashed. I sign it with my wallet through Mobile Wallet Adapter, and anchor the hash on Solana with a memo.
> Seal a chart *you* took, and you can later prove this exact file existed by then.
> A signature shows who issued it. Not that the chart is true."

*Why it works:* the Solana Mobile judges look for MWA, Seed Vault, the Genesis Token and dApp Store readiness. Say by name, on screen, only what the recording shows: on the Galaxy A15 that is MWA and the signed devnet memo. (On a Seeker: "signed with Seed Vault".)

## 1:50–2:05 · Anyone can verify the file
**Screen (REC):** on the receipt page, "Check a file". Pick the original: **Same file**. Pick a copy re-sent through Telegram: **Different file**.

> "Anyone can check a file against a receipt. The original matches. A recompressed copy has a different fingerprint, and it says so."

## 2:05–2:30 · Every result explains itself
**Screen (REC):** "How we know": the printed values as intervals next to the CoinGecko ranges, the candidate pools with the reasons others were set aside, the list of API calls, and the method version.

> "Every result shows its working: each printed number next to the CoinGecko range it was checked against, every pool considered, every call made.
> On our development screenshots it has not given a wrong date. When the numbers don't pin a moment, it declines."

**Before recording, check this claim against the dev results and fill in the caption:** `[N] development screenshots · [0] wrong dates · [D] declined`. If it is not exactly true, cut the second sentence.

## 2:30–2:50 · Close
**Screen:** FILM 1:22–1:26 (the end card), with the links over it.
**Caption:** `[repo URL] · [APK URL] · Data: CoinGecko · Built for Solana Seeker`

> "Screenshots travel. Their timestamps don't.
> Afterchart puts the time back.
> Every chart has an *after*."

---

## Recording checklist
- Use fresh screenshots taken that day, so their file names show the true time. Have the result ready, and pre-check it, before you record.
- Turn on Do Not Disturb. Charge the battery above 50%. Use the same font size as in your other footage.
- Record each scene as its own clip, and do two takes of each tap flow.
- Record the narration separately, in a quiet room, phone 20 cm from your mouth; read slower than feels natural.
- Captions: burn them in, white Inter on a 60% black strip, bottom third.
- Waits: cut them. If you speed one up, show "×2" on screen.
- Export at 1080p, 30 fps. Upload to YouTube **unlisted** and check it plays in a logged-out browser.

## The launch film on its own
`D:\afterchart-video\out\film\`: `when-master.mp4` (86 s), `when-30s.mp4`, `when-15s.mp4`, with subtitles burned in and their own original score (synthesised for the film, no samples), plus `Poster-0000.jpg`, `Thumb-0000.jpg` and SRT files. Use it as the trailer for X and the submission page. Its score is never under narration: in the demo, use `when-master-clean.mp4`.
