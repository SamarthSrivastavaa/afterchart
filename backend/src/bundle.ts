/**
 * Evidence bundle (B8): canonicalised with RFC 8785 (JCS), then SHA-256 (hex). The hash is
 * the bundle's id. Anyone can recompute it from `/r/{hash}.json`.
 */
import { createHash } from 'node:crypto';
import canonicalize from 'canonicalize';

export const BUNDLE_VERSION = 'afterchart-bundle-v1';

/** RFC 8785 canonical JSON. Throws on values JSON cannot represent exactly (NaN, Infinity). */
export function canonicalJson(value: unknown): string {
  assertJsonSafe(value, '$');
  const s = canonicalize(value);
  if (s === undefined) throw new Error('bundle is not serialisable');
  return s;
}

export function bundleHash(bundle: unknown): string {
  return createHash('sha256').update(canonicalJson(bundle), 'utf8').digest('hex');
}

function assertJsonSafe(v: unknown, path: string): void {
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`bundle value at ${path} is not finite`);
  if (v === undefined) throw new Error(`bundle value at ${path} is undefined`);
  if (Array.isArray(v)) v.forEach((x, i) => assertJsonSafe(x, `${path}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) assertJsonSafe(x, `${path}.${k}`);
}
