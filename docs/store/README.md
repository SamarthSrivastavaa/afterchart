# dApp Store listing (T48)

Assets for the Solana dApp Store listing. Every value in [brackets] is filled in at T48 from the real build, results and links. Nothing here is a measured number yet.

## Files

| File | What | Status |
| --- | --- | --- |
| `icon-512.png` | App icon, 512 × 512 PNG | [to add] |
| `banner.png` | Listing banner, at the size the publisher portal asks for | [to add; size: see the portal] |
| `screenshots/01-result.png` | A DATED result: headline, THEN / NOW / AFTER | [to add, from the Seeker] |
| `screenshots/02-how-we-know.png` | "How we know" with the fingerprint table | [to add] |
| `screenshots/03-several.png` | SEVERAL MOMENTS or CAN'T DATE with its reason | [to add] |
| `screenshots/04-receipt.png` | The receipt screen with the trust line | [to add] |

Screenshots come from the release build on the Seeker. They show dev captures only, and nothing private (balances, chats). The minimum set (cut ladder, step 7) is the icon, 4 screenshots and the description; the banner is added only if time allows.

## Listing text (draft)

**Name:** Afterchart

**Short description:** Find when a crypto chart screenshot was taken, and what happened next.

**Long description:**

> Share a screenshot of a token chart from [supported apps]. Afterchart reads the price and the [fields read: e.g. 5m, 1h, 6h and 24h changes] printed on it. It treats each printed number as the range of values that round to it, then checks CoinGecko's on-chain price history minute by minute for the moments where all of them fit at once.
>
> The answer is one of three:
> - **DATED**: one time window, for example "Taken Dec 14, 14:05–14:20 UTC".
> - **SEVERAL MOMENTS**: every window that fits.
> - **CAN'T DATE**: no answer, with the reason.
>
> For a dated screenshot it shows THEN (the price in that window), NOW, and what happened after: the change since, the largest rise and fall based on hourly closes, and the LP withdrawals CoinGecko records on DEXes where it has them.
>
> "How we know" lists every number read, each pool considered and why, and each printed range beside CoinGecko's range at that window. You can issue a receipt by signing it with your wallet, and optionally anchor its hash on Solana devnet.
>
> Accuracy on [N] screenshots taken for the benchmark: [confidently wrong count and rate, from RESULTS.md]. [The mandatory limitation sentence from PLAN D, verbatim.]
>
> No account and no login. Screenshots are processed and dropped; only their hash is kept, unless you publish a receipt with the image. Signed receipts, including the issuing wallet address, are public and permanent. Data: CoinGecko.

**Category:** [Tools / Finance: choose in the portal]

**Privacy policy URL:** [backend URL]/privacy

**Website / source:** [GitHub repo URL]

**Release:** [GitHub release URL], APK SHA-256 [sha256]

## Checks before submitting

- [ ] Every [bracket] above replaced with a real value, with the benchmark numbers copied from `benchmark/results/RESULTS.md`
- [ ] Wording describes the record, never people (no "fake", "scam", "rug", "LARP")
- [ ] No hackathon competitor named
- [ ] The privacy URL opens from a logged-out browser
