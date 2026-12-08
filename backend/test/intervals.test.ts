import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { agreePasses, parsePrinted, passAgreement, type ParsedNumber } from '../src/intervals.ts';

function iv(p: ParsedNumber | null): readonly [number, number] {
  if (!p) throw new Error('expected a parse');
  return p.interval;
}

/** The interval contains [lo, hi] exactly and is at most `slack` (relative) wider. */
function covers(p: ParsedNumber | null, lo: number, hi: number, slack = 1e-9) {
  const [a, b] = iv(p);
  expect(a).toBeLessThanOrEqual(lo);
  expect(b).toBeGreaterThanOrEqual(hi);
  expect(lo - a).toBeLessThanOrEqual(Math.abs(lo) * slack + 1e-300);
  expect(b - hi).toBeLessThanOrEqual(Math.abs(hi) * slack + 1e-300);
}

describe('levels (B5 examples)', () => {
  it('$1.2M → [1.15M, 1.3M]', () => {
    const p = parsePrinted('$1.2M', { kind: 'level' });
    expect(p?.value).toBe(1_200_000);
    expect(p?.notation).toBe('suffix');
    covers(p, 1_150_000, 1_300_000);
  });

  it('suffixes K, M, B', () => {
    expect(parsePrinted('$12.3K', { kind: 'level' })?.value).toBe(12_300);
    covers(parsePrinted('$4B', { kind: 'level' }), 3.5e9, 5e9);
  });

  it('plain decimals', () => {
    const p = parsePrinted('$1234.56', { kind: 'level' });
    expect(p?.value).toBe(1234.56);
    expect(p?.decimals).toBe(2);
    covers(p, 1234.555, 1234.57);
    expect(parsePrinted('0.0001234', { kind: 'level' })?.value).toBe(0.0001234);
  });

  it('thousands commas only when the source groups digits, and only in valid groups', () => {
    expect(parsePrinted('$1,234.56', { kind: 'level' })).toBeNull(); // OCR may have swapped . and ,
    expect(parsePrinted('$1,234.56', { kind: 'level', grouping: true })?.value).toBe(1234.56);
    expect(parsePrinted('$1,234,567', { kind: 'level', grouping: true })?.value).toBe(1_234_567);
    for (const raw of ['$1,23', '$12,34.5', '1,2345', '1,234,56', '0,123', ',123']) {
      expect(parsePrinted(raw, { kind: 'level', grouping: true })).toBeNull();
    }
  });

  it('$ presence follows the source', () => {
    expect(parsePrinted('55.12', { kind: 'level', dollar: 'required' })).toBeNull(); // `$5.12` with `$` misread
    expect(parsePrinted('$5.12', { kind: 'level', dollar: 'required' })?.value).toBe(5.12);
    expect(parsePrinted('$5.12', { kind: 'level', dollar: 'forbidden' })).toBeNull();
  });

  it('suffix presence follows the field (B and 8 look alike)', () => {
    expect(parsePrinted('$1.2B', { kind: 'level', suffix: 'forbidden' })).toBeNull();
    expect(parsePrinted('$1.28', { kind: 'level', suffix: 'required' })).toBeNull();
    expect(parsePrinted('$1.2B', { kind: 'level', suffix: 'required' })?.value).toBe(1.2e9);
  });

  it('rejects letters, stray symbols and non-canonical forms', () => {
    for (const raw of [
      '$1.O2', '$l.02', '$1.2I', '$S.12', '$1.2MM', '1..2', '', '$', '.5', '5.', '$.5', '0012', '00.5',
      'K', '1e5', 'Infinity', 'NaN', '0x1F', '1_000', '1 234', '$1.2 M', '$-1', '1.2k', '１２', '٣',
    ]) {
      expect(parsePrinted(raw, { kind: 'level', grouping: true })).toBeNull();
    }
  });

  it('rejects a sign or % on a level', () => {
    expect(parsePrinted('-$1.2M', { kind: 'level' })).toBeNull();
    expect(parsePrinted('+1.2', { kind: 'level' })).toBeNull();
    expect(parsePrinted('12.3%', { kind: 'level' })).toBeNull();
  });

  it('refuses values too small to be real prices (no underflow to zero)', () => {
    expect(parsePrinted(`0.${'0'.repeat(400)}5`, { kind: 'level' })).toBeNull();
    expect(parsePrinted('0.0₄₀₀5', { kind: 'level', subscript: 'total' })).toBeNull();
    expect(parsePrinted('0.0₃₂₀5', { kind: 'level', subscript: 'total' })).toBeNull();
  });
});

describe('subscript zeros', () => {
  it('total: 0.0₄5123 = 0.00005123', () => {
    const p = parsePrinted('$0.0₄5123', { kind: 'level', subscript: 'total' });
    expect(p?.value).toBe(0.00005123);
    expect(p?.decimals).toBe(8);
    covers(p, 0.000051225, 0.00005124);
  });

  it('additional: 0.0₄5123 = 0.000005123 (PLAN B5 example)', () => {
    const p = parsePrinted('$0.0₄5123', { kind: 'level', subscript: 'additional' });
    expect(p?.value).toBe(0.000005123);
    expect(p?.notation).toBe('subscript');
    covers(p, 0.0000051225, 0.000005124);
  });

  it('refuses a subscript when the source convention is not set', () => {
    expect(parsePrinted('$0.0₄5123', { kind: 'level' })).toBeNull();
  });

  it('accepts multi-digit subscripts and refuses forms no formatter prints', () => {
    expect(parsePrinted('0.0₁₂7', { kind: 'level', subscript: 'additional' })?.value).toBe(7e-14);
    const bad = ['1.0₄5', '0.0₄', '0.₄5', '0.0₄0512', '0.0₄5K', '0.0₂5', '0.0₀5'];
    for (const raw of bad) expect(parsePrinted(raw, { kind: 'level', subscript: 'total' })).toBeNull();
    expect(parsePrinted('0.0₁5', { kind: 'level', subscript: 'additional' })).toBeNull(); // 2 zeros < 3
    expect(parsePrinted('-0.0₄5%', { kind: 'change', subscript: 'total' })).toBeNull(); // levels only
  });
});

describe('changes', () => {
  it('+12.3% → [12.25, 12.4]', () => {
    const p = parsePrinted('+12.3%', { kind: 'change' });
    expect(p?.value).toBe(12.3);
    covers(p, 12.25, 12.4);
  });

  it('every minus variant; negatives cover rounding, floor and truncation toward zero', () => {
    for (const raw of ['-12.3%', '−12.3%', '–12.3%', '‐12.3%', '‑12.3%', '﹣12.3%', '－12.3%']) {
      const p = parsePrinted(raw, { kind: 'change' });
      expect(p?.value).toBe(-12.3);
      covers(p, -12.4, -12.2);
    }
    for (const raw of ['+−1%', '--1%', '-.5%', '+12.3 %']) expect(parsePrinted(raw, { kind: 'change' })).toBeNull();
  });

  it('an unsigned change is positive only when the source omits +', () => {
    expect(parsePrinted('12.3%', { kind: 'change' })).toBeNull();
    expect(parsePrinted('12.3%', { kind: 'change', plusOmitted: true })?.value).toBe(12.3);
    expect(parsePrinted('0.00%', { kind: 'change' })?.value).toBe(0);
  });

  it('zero covers both directions whatever its printed sign', () => {
    for (const raw of ['0.0%', '+0.0%', '-0.0%']) {
      const p = parsePrinted(raw, { kind: 'change' });
      expect(Object.is(p?.value, 0)).toBe(true);
      covers(p, -0.1, 0.1);
    }
  });

  it('suffixed changes (+1.2K%)', () => {
    const p = parsePrinted('+1.2K%', { kind: 'change' });
    expect(p?.value).toBe(1200);
    covers(p, 1150, 1300);
  });

  it('requires % on a change', () => {
    expect(parsePrinted('+12.3', { kind: 'change' })).toBeNull();
  });
});

describe('measured rounding rules (after T14)', () => {
  it('round: [v − u/2, v + u/2]', () => {
    covers(parsePrinted('$1.2M', { kind: 'level', rule: 'round' }), 1_150_000, 1_250_000);
    covers(parsePrinted('0.0%', { kind: 'change', rule: 'round' }), -0.05, 0.05);
  });

  it('truncate (toward zero): [v, v + u] for positives, [v − u, v] for negatives', () => {
    covers(parsePrinted('$1.2M', { kind: 'level', rule: 'truncate' }), 1_200_000, 1_300_000);
    covers(parsePrinted('-12.3%', { kind: 'change', rule: 'truncate' }), -12.4, -12.3);
    covers(parsePrinted('0.0%', { kind: 'change', rule: 'truncate' }), -0.1, 0.1);
  });

  it('floor: [v, v + u] for every sign', () => {
    covers(parsePrinted('-12.3%', { kind: 'change', rule: 'floor' }), -12.3, -12.2);
    covers(parsePrinted('0.0%', { kind: 'change', rule: 'floor' }), 0, 0.1);
  });
});

describe('two-pass agreement', () => {
  const a = parsePrinted('$1.23M', { kind: 'level' });
  it('keeps a field only when both passes read the same digits', () => {
    expect(agreePasses(a, parsePrinted('$1.23M', { kind: 'level' }))).toEqual(a);
    expect(agreePasses(a, parsePrinted('$1.28M', { kind: 'level' }))).toBeNull();
    expect(passAgreement(a, parsePrinted('$1.28M', { kind: 'level' }))).toBe('disagree');
    expect(passAgreement(null, a)).toBe('pass1_unreadable');
    expect(passAgreement(a, null)).toBe('pass2_unreadable');
  });

  it('a different notation of the same value is disagreement', () => {
    const g = parsePrinted('$1,200,000', { kind: 'level', grouping: true });
    expect(agreePasses(g, parsePrinted('$1.2M', { kind: 'level' }))).toBeNull();
  });
});

// ---- properties ----------------------------------------------------------------

type Mode = 'round' | 'trunc' | 'floor';
const fmt = (x: number, d: number, mode: Mode) => {
  const f = 10 ** d;
  const y = mode === 'round' ? Math.round(x * f) / f : mode === 'trunc' ? Math.trunc(x * f) / f : Math.floor(x * f) / f;
  return y.toFixed(d);
};
const modeArb = fc.constantFrom<Mode>('round', 'trunc', 'floor');

describe('properties', () => {
  it('changes: the interval contains the true value and is tight', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -99.99, max: 5000, noNaN: true }),
        fc.integer({ min: 0, max: 3 }),
        modeArb,
        fc.constantFrom('-', '−'),
        fc.boolean(),
        (x, d, mode, minus, omitPlus) => {
          const s = fmt(x, d, mode);
          const neg = s.startsWith('-') && Number(s) !== 0;
          const body = s.replace(/^-/, '');
          const raw = neg ? `${minus}${body}%` : `${omitPlus ? '' : '+'}${body}%`;
          const p = parsePrinted(raw, { kind: 'change', plusOmitted: omitPlus });
          if (!p) return false;
          const u = 10 ** -d;
          const width = p.interval[1] - p.interval[0];
          const maxWidth = p.value > 0 ? 1.5 * u : 2 * u;
          // allow for the deliberate outward padding (1e-12 relative at each end)
          const tight = width <= maxWidth + 4e-12 * Math.max(Math.abs(x), u);
          return p.interval[0] <= x && x <= p.interval[1] && tight && p.value === (neg ? -Number(body) : Number(body));
        },
      ),
      { numRuns: 5000 },
    );
  });

  it('levels with K/M/B: the interval contains the true value and is tight', () => {
    fc.assert(
      fc.property(fc.double({ min: 1000, max: 9.99e11, noNaN: true }), fc.integer({ min: 0, max: 2 }), modeArb, (x, d, mode) => {
        const [div, suf, e] = x >= 1e9 ? [1e9, 'B', 9] : x >= 1e6 ? [1e6, 'M', 6] : [1e3, 'K', 3];
        const body = fmt(x / div, d, mode);
        const p = parsePrinted(`$${body}${suf}`, { kind: 'level' });
        if (!p) return false;
        const u = 10 ** -d * div;
        const tight = p.interval[1] - p.interval[0] <= 1.5 * u + 4e-12 * x;
        return p.interval[0] <= x && x <= p.interval[1] && tight && p.value === Number(`${body}e${e}`);
      }),
      { numRuns: 5000 },
    );
  });

  it('subscript prices under both conventions, over the whole rounding and truncation cell', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 15 }),
        fc.integer({ min: 1, max: 999_999 }),
        fc.double({ min: -0.5, max: 0.999, noNaN: true }),
        fc.constantFrom<'total' | 'additional'>('total', 'additional'),
        (zeros, mantissa, offset, conv) => {
          const mant = String(mantissa);
          const n = conv === 'total' ? zeros : zeros - 1;
          const subs = [...String(n)].map((ch) => '₀₁₂₃₄₅₆₇₈₉'[Number(ch)]).join('');
          const decimals = zeros + mant.length;
          const x = (mantissa + offset) * 10 ** -decimals;
          const p = parsePrinted(`$0.0${subs}${mant}`, { kind: 'level', subscript: conv });
          return !!p && p.value === Number(`0.${'0'.repeat(zeros)}${mant}`) && p.interval[0] <= x && x <= p.interval[1];
        },
      ),
      { numRuns: 2000 },
    );
  });

  it('fuzz: any accepted string is read losslessly (every character accounted for)', () => {
    const alphabet = fc.constantFrom(...'0123456789.,KMBOlIS$%+-−–'.split(''));
    fc.assert(
      fc.property(fc.array(alphabet, { maxLength: 10 }).map((a) => a.join('')), fc.constantFrom<'level' | 'change'>('level', 'change'), fc.boolean(), (raw, kind, grouping) => {
        const p = parsePrinted(raw, { kind, grouping, plusOmitted: true });
        if (!p) return true;
        // Rebuild the printed string from the parse and compare with the input, normalised.
        const norm = raw.replace(/[−–]/g, '-').replace(/^\+/, '').replace('$', '').replace(/,/g, '');
        const [, digits, exp] = p.key.split('|');
        const suffix = { '0': '', '3': 'K', '6': 'M', '9': 'B' }[exp!] ?? '?';
        const rebuilt = `${p.value < 0 ? '-' : ''}${digits}${suffix}${kind === 'change' ? '%' : ''}`;
        return norm.replace(/^-(?=0(\.0*)?[KMB]?%?$)/, '') === rebuilt;
      }),
      { numRuns: 20_000 },
    );
  });
});
