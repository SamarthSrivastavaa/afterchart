# Afterchart design system (v3)

Afterchart should feel like a premium instrument, Seeker-grade. Every screen is an experience: true-black space, soft cards, one luminous accent, and numbers as the hero. The builder's brief is "EXPERIENCE OVERHAUL v3" (decisions Dec 12); the reference images are in `docs/design/refs/`. We match their level and copy nothing.

The values live in `app/src/theme/tokens.ts` and `type.ts`. `app/src/global.css` mirrors the colours for HeroUI Native. `app/test/theme.test.ts` checks contrast, colour-blind separation, the CSS mirror and the bundled fonts.

## Colour

| Token | Value | Use |
|---|---|---|
| `bg` | `#030505` | True-black canvas |
| `surface1` / `2` / `3` | `#101312` / `#161A19` / `#1D2221` | Soft cards; elevation by tint, never shadows |
| `hairline` | `#262C2B` | 1 px borders |
| `text` / `textSecondary` / `textTertiary` | `#F2F5F4` / `#A6B0AD` / `#808B88` | Text levels |
| `accent` → `accentDeep` | `#3CF2C9` → `#0EA5A0` | **The signature aurora:** primary action, DATED, the locked window band, glows |
| `onAccent` | `#02110E` | Text on the aurora |
| `rise` | `#B4E85A` | A rise, always with `+` and `▲`. Lime, deliberately not the accent hue |
| `fall` | `#FF7468` | A fall, always with `−` and `▼` |
| `several` | `#F5B544` | SEVERAL MOMENTS |
| `cantDate` | `#8E9696` | CAN'T DATE: graphite, never red. Declining is honest, not an error |

**Contrast:** every text and semantic colour reaches WCAG AA (4.5:1) on `bg`, `surface1` and `surface2`.

**Colour-blind check.** The ΔE (CIE76) between colours under the Machado 2009 simulations:

| Pair | Deuteranopia | Protanopia | Tritanopia | Note |
|---|---|---|---|---|
| accent vs rise | 55.6 | 56.8 | 37.4 | Tested: at least 30 in each simulation |
| rise vs fall | 25.9 | 56.4 | 84.3 | Tested: at least 20; signs and arrows carry the meaning too |
| rise vs several | 7.9 | 13.7 | 51.1 | Close for deuteranopes |

Rise and several never encode the same thing in the same place: amber only marks a state badge, and a rise always carries its sign and arrow.

## Type

- **Inter** for the interface and **JetBrains Mono** for every number. Both are bundled as files (`app/assets/fonts/`, SIL Open Font License, licences beside them) and embedded by expo-font.
- **Weights come from the font family**, not `fontWeight`.

| Style | Font, size / line | Use |
|---|---|---|
| `hero` | Mono Medium 40 / 46 | Hero prices and changes. Decimals are drawn lighter and smaller (`<Price>`): `$0.00`*`4211`* |
| `stat` | Mono Medium 24 / 30 | Stat tiles |
| `largeTitle` | Inter Bold 30 / 36 | Screen titles |
| `headline` | Inter SemiBold 22 / 28 | The verdict |
| `title` | Inter SemiBold 17 / 24 | Card titles |
| `body`, `bodyStrong` | Inter 15 / 22 | Running text |
| `label` | Inter SemiBold 12 / 16, upper case, +0.6 tracking | Card labels |
| `caption` | Inter 13 / 18 | Units, notes, attribution |
| `mono` | Mono 13 / 18 | Hashes, addresses |

**One price formatter** (`usd()`, `priceParts()`):
- four significant digits below $1;
- two decimals from $1; whole dollars from $1,000;
- tiny prices with a subscript zero count, as DexScreener prints them (`$0.0₄4211`).

**Dynamic type:** up to 130 %, also for HeroUI text. Layouts wrap; a number never wraps mid-number and is never cut off.

## Space and shape

- 4-point base, 8-point rhythm. Cards breathe at 20–24.
- Card radius 24, sheets 28, chips 16, buttons 18. Hairline borders.
- Touch targets at least 44 dp; primary buttons 56 dp.
- Bottom tab bar 64 dp with a raised, glowing centre button (64 dp).

## Light and motion

- **Glows:** the aurora gradient, soft and blurred (Skia), behind the primary action, the DATED verdict card, the locked window band and hero graphics. At most one glow per view.
- **Motion:** 150–320 ms, ease-out or spring. The signature moments are the opening intro (about 2 s, then 0.8 s on later launches, skippable) and the window locking with a soft pulse and a light haptic.
- **Every animation follows something real** (a stage the server reported, a result that arrived), never a timer pretending to work.
- **Reduced motion:** every animation becomes an instant state change, and the intro is skipped.

## States every screen designs

- **Empty, loading, error, offline:** each with a small lit illustration (code-drawn), a title, one line of reason, and a primary and a secondary action.
- **Offline** always offers the saved samples.

## Copy

- Sentence case, plain words, no exclamation marks.
- Words describe the record, never people.
- **Times:** each moment in UTC once. The local time is shown underneath with the zone abbreviation, never repeated on every line.
- "Data: CoinGecko" on every data screen.
- Samples are labelled "Saved sample · analysed <date>".

## Accessibility

- AA contrast.
- A screen-reader label on every element. Figures are read in full ("0.002119 dollars, up 25.8 percent since then").
- Dynamic type to 130 %.
- A reduced-motion fallback for every animation.

## Graphics

- **Everything is drawn in code** (Skia or SVG): the app icon, the splash, the hero graphics and the state illustrations. No stock art, no generated images.
- `scripts/export-icons.ts` (with sharp, from `backend/`) exports the icon and splash PNGs at every Android size.
