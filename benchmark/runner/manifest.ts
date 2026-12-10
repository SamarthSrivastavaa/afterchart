/**
 * Ground-truth manifest (benchmark/PROTOCOL.md section 3). Used by the pool checker (T04)
 * and the scorer (T12). The checking pipeline itself never reads the manifest.
 */

export const MANIFEST_COLUMNS = [
  'capture_id',
  'file_name',
  'sha256',
  't_star_utc',
  'source',
  'network',
  'pool_address',
  'token_address',
  'session_id',
  'clock_offset_s',
  'set',
  'category',
  'notes',
] as const;

export type ManifestRow = Record<(typeof MANIFEST_COLUMNS)[number], string>;

/** RFC 4180 CSV: quoted fields, doubled quotes, CRLF or LF line ends. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  const s = text.replace(/^﻿/, '');
  while (i < s.length) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
    i++;
  }
  if (quoted) throw new Error('CSV: unterminated quoted field');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0]!.trim() === ''));
}

/** Parse a manifest; the header must equal MANIFEST_COLUMNS exactly. */
export function parseManifest(text: string): ManifestRow[] {
  const [header, ...rows] = parseCsv(text);
  if (!header || header.join(',') !== MANIFEST_COLUMNS.join(',')) {
    throw new Error(`Manifest header must be: ${MANIFEST_COLUMNS.join(',')}`);
  }
  return rows.map((r, n) => {
    if (r.length !== MANIFEST_COLUMNS.length) throw new Error(`Manifest row ${n + 2}: expected ${MANIFEST_COLUMNS.length} fields, got ${r.length}`);
    return Object.fromEntries(MANIFEST_COLUMNS.map((c, k) => [c, r[k]!.trim()])) as ManifestRow;
  });
}

/**
 * Unix seconds from ISO 8601 UTC to the second (`2026-12-08T16:45:30Z`), or null for any
 * other form, including impossible dates (`2026-02-30…`) and local times without `Z`.
 */
export function parseIsoUtc(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(s)) return null;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== s.replace('Z', '.000Z')) return null;
  return ms / 1000;
}

/** T* as Unix seconds; throws on anything but ISO 8601 UTC to the second. */
export function tStarSeconds(row: ManifestRow): number {
  const t = parseIsoUtc(row.t_star_utc);
  if (t === null) throw new Error(`${row.capture_id}: t_star_utc must look like 2026-12-08T16:45:30Z`);
  return t;
}

/**
 * Address equality as the chains define it: EVM addresses (0x…) are case-insensitive and
 * the API returns them lowercase, while Solana's base58 addresses are case-sensitive.
 */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  if (a == null || b == null) return false;
  return /^0x/i.test(a) && /^0x/i.test(b) ? a.toLowerCase() === b.toLowerCase() : a === b;
}
