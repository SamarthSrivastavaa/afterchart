/**
 * The Afterchart mark's geometry in a 100 × 100 box (the before in grey, the after in the aurora,
 * the cursor and its rail) and its colours. One source, mark.json: drawn by ui/Mark.tsx and
 * exported as the app icon and splash by scripts/export-icons.ts, so both always match.
 */
import mark from './mark.json'

export const MARK_GEOMETRY = mark.geometry
export const MARK_COLORS = mark.colors
