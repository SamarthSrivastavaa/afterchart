# Afterchart design system

The app reads as a forensic instrument: quiet surfaces, one accent, and numbers as the hero. It is dark only in v1. Every value below lives in `app/src/theme/tokens.ts`. `app/src/global.css` maps the same values onto HeroUI Native's variables, and a test checks that the two match.

## Colour

Surfaces are near-black and tinted, never pure `#000`. Elevation comes from a lighter surface, never from a shadow.

| Token | Value | Use |
|---|---|---|
| `bg` | `#0B0D10` | Screen background |
| `surface1` | `#12161B` | Cards |
| `surface2` | `#191E25` | Raised parts inside a card (the timeline track, table header) |
| `surface3` | `#212732` | Pressed states, selected rows |
| `hairline` | `#2A313B` | 1 px borders and dividers |
| `text` | `#F1F3F6` | Primary text and numbers |
| `textSecondary` | `#A9B2BE` | Labels, secondary lines |
| `textTertiary` | `#7F8997` | Captions, attribution, units |
| `accent` | `#7DA6FF` | Actions, links, focus, and the DATED state. Nothing else |
| `onAccent` | `#0B0D10` | Text on accent fills |
| `rise` | `#3FD49A` | A rise. Always with `+` and `▲` |
| `fall` | `#FF7A7A` | A fall. Always with `−` and `▼` |
| `several` | `#F2B84B` | SEVERAL MOMENTS |
| `cantDate` | `#9AA3AF` | CAN'T DATE. Neutral grey, never red: declining to answer is honest, not an error |

**Rules:**
- Colour is never the only signal. A change shows its sign and an arrow; a state shows its name in words.
- The rise/fall pair differs in lightness as well as hue (green is lighter), so it stays apart under deuteranopia and protanopia.
- Red appears only for falls. Errors use neutral surfaces with plain text, because a refusal is not an alarm.

**Contrast (WCAG AA, checked in `test/theme.test.ts`):** body text and numbers reach at least 4.5:1 on `bg`, `surface1` and `surface2`, and so do `textTertiary` and every semantic colour used as text. The lowest is `textTertiary` on `surface2`, at 4.73:1. `textTertiary` is never used on `surface3`, where it would be 4.23:1.

## Type

- **One sans:** the platform's own (Roboto on Android). No bundled font, so nothing to load and nothing to fail.
- **Every number uses tabular figures** (`fontVariant: ['tabular-nums']`), so digits line up in cards and tables.
- **Addresses, hashes and signatures** use the platform monospace.

| Style | Size / line | Weight | Use |
|---|---|---|---|
| `display` | 34 / 40 | 600 | THEN / NOW / AFTER figures |
| `headline` | 22 / 28 | 600 | The result's headline sentence |
| `title` | 17 / 24 | 600 | Card and section titles |
| `body` | 15 / 22 | 400 | Running text |
| `label` | 12 / 16 | 600, +0.6 letter spacing, upper case | Card labels (`THEN`), table heads |
| `caption` | 13 / 18 | 400 | Units, time zones, attribution |
| `mono` | 13 / 18 | 400 | Addresses, hashes |

**Dynamic type:** text scales with the system setting up to 130 % (`maxFontSizeMultiplier = 1.3`, also passed to HeroUI's provider). Layouts wrap instead of truncating, and a price is never cut off or shrunk. THEN and NOW sit side by side only when both values fit; they stack when either value is longer than fits half the width at the current font scale: about (width / 2 − 50) / (20 × scale) characters (`figuresLayout`; 6 characters at 360 dp). AFTER always takes the full width.

## Space, shape, touch

- **Spacing:** an 8-point grid, with steps 4, 8, 12, 16, 24, 32, 48. Screen padding is 16; gaps between cards are 12.
- **Shape:** card radius 14, sheet and dialog radius 16, chip radius 999. Borders are 1 px `hairline`.
- **Touch:** every touch target is at least 44 × 44 dp; primary buttons are 52 dp tall, other buttons 48 dp, all with the card radius (HeroUI Native's Button, sized in `ui/ActionButton.tsx`). HeroUI's own base radius is left at its default.

## Motion

- **Timing:** 150–250 ms, ease-out (`Easing.out(Easing.cubic)`).
- **One meaningful animation per screen at most.** On Result it is the window "locking in": the window band on the timeline narrows from the searched range to the dated window in 250 ms. Everything else appears without movement, apart from HeroUI's own loading shimmer (which follows the system's reduced-motion setting) and the active step's spinner on the Checking screen (Reanimated's default handling).
- **Reduced motion** (system setting) turns every animation into an instant state change.

## States every screen designs

Every screen designs its **empty**, **loading**, **error** and **offline** states. There are no blank screens and no raw error text: each error has a title, one line of reason and one action.

## Copy

- Sentence case, plain words, no exclamation marks. Words describe the record, never people: never "fake", "scam", "rug" or "LARP".
- Every number has its unit.
- Every time is shown in UTC with local time beside it, e.g. `Dec 10 2026, 14:25 UTC · 19:55 UTC+5:30` (`dateTimeText`; the local offset is taken at that moment).
- "Data: CoinGecko" appears on every screen that shows market data.

## Accessibility

- Every interactive element has an `accessibilityRole` and an `accessibilityLabel`.
- Figures read in full: "Price now: 0.002119 dollars, up 25.8 percent since then", never "dollar zero point" (`spokenUsd`, `speakPrices`, `signedChange().spoken`).
- State badges read the state's name.
- Focus order follows reading order.

## Where it lives

- `app/src/theme/tokens.ts` holds the values above.
- `app/src/theme/type.ts` holds the text styles.
- `app/src/ui/` holds the components built from them: AppText, Card, Screen, StateBadge, Change, Figure, Timeline, ActionButton, Notice, ErrorNotice, Loading, Steps, and the screen bodies ResultView, HowWeKnowView and CheckingView.
- `app/src/app/dev/gallery.tsx` renders every state: real saved dev results for CAN'T DATE, and labelled synthetic examples for DATED and SEVERAL (no dev capture is dated yet). The route is linked only in development builds; in a release build it renders "Not available".
