import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Environment, validated once at startup. Secrets are never logged. */
const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  /** CoinGecko Pro (Analyst) key. */
  COINGECKO_API_KEY: z.string().min(1),
  COINGECKO_BASE_URL: z.string().url().default('https://pro-api.coingecko.com/api/v3'),
  /** SQLite file on the persistent disk. */
  DB_PATH: z.string().min(1).default('data/afterchart.db'),
  /** Commit shown by /health. Render sets RENDER_GIT_COMMIT on every deploy. */
  RENDER_GIT_COMMIT: z.string().optional(),
  GIT_COMMIT: z.string().optional(),
  /** Git tag of the method, e.g. method-v1.0.0. */
  METHOD_TAG: z.string().default('untagged'),
  /** Proxies in front of the service that append to X-Forwarded-For (Render: 1). Q25. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Refuse new uncached checks below this many remaining credits (B4). */
  CREDIT_FLOOR: z.coerce.number().int().nonnegative().default(50_000),
  /** Devnet RPC for receipts and the blockhash proxy. */
  SOLANA_DEVNET_RPC_URL: z.string().url().default('https://api.devnet.solana.com'),
  /** Keyed mainnet RPC for the read-only Genesis Token check. */
  SOLANA_MAINNET_RPC_URL: z.string().url().optional(),
  /** Snapshot of the database to a PRIVATE GitHub repo (snapshot.ts), for hosts whose disk is wiped on restart. Both or neither. */
  SNAPSHOT_GITHUB_REPO: z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
  SNAPSHOT_GITHUB_TOKEN: z.string().min(1).optional(),
  SNAPSHOT_PATH: z.string().min(1).default('afterchart-snapshot.db'),
  /** Check ids of the saved samples served by GET /v1/samples, comma-separated (T25). */
  SAMPLE_CHECK_IDS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((x) => x.trim()).filter(Boolean)),
  /**
   * TEST ONLY (PLAN E Reliability, "CoinGecko timeout: a short-timeout test flag"): `1` makes
   * every check's CoinGecko deadline pass as soon as OCR is done, so every check that reaches
   * CoinGecko ends CAN'T DATE "data timeout" (stored results are not reused). Refused with a
   * frozen METHOD_TAG; reported by /health; the benchmark runner refuses such a backend.
   */
  TEST_DATA_TIMEOUT: z.enum(['1', 'true']).optional().transform((v) => v !== undefined),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // An empty value (e.g. copied from .env.example) counts as unset.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    // Report only which variables are wrong, never their values.
    const names = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Invalid environment: ${names}`);
  }
  if (Boolean(parsed.data.SNAPSHOT_GITHUB_REPO) !== Boolean(parsed.data.SNAPSHOT_GITHUB_TOKEN)) {
    throw new Error('Invalid environment: SNAPSHOT_GITHUB_REPO, SNAPSHOT_GITHUB_TOKEN (set both or neither)');
  }
  const hasSnapshot = Boolean(parsed.data.SNAPSHOT_GITHUB_REPO);
  // On Render only /var/data survives deploys, unless a snapshot restores the data after a wipe.
  if (cleaned.RENDER && !hasSnapshot && !parsed.data.DB_PATH.startsWith('/var/data/')) {
    throw new Error('Invalid environment: DB_PATH must be on the persistent disk (/var/data/...) on Render');
  }
  if (parsed.data.TEST_DATA_TIMEOUT && /^method-v/.test(parsed.data.METHOD_TAG)) {
    throw new Error('Invalid environment: TEST_DATA_TIMEOUT is for test instances only, never with a frozen METHOD_TAG');
  }
  return parsed.data;
}

export function commitOf(env: Pick<Env, 'RENDER_GIT_COMMIT' | 'GIT_COMMIT'>): string {
  return env.RENDER_GIT_COMMIT ?? env.GIT_COMMIT ?? 'dev';
}

/** Tolerances, caps and W_max (B6). Hashed into method_version. */
const MethodConfigSchema = z.object({
  epsilon_level: z.number().nonnegative(),
  tau_pp: z.object({
    m5: z.number().nonnegative(),
    h1: z.number().nonnegative(),
    h6: z.number().nonnegative(),
    h24: z.number().nonnegative(),
  }),
  w_max_minutes: z.number().int().positive(),
  merge_gap_minutes: z.number().int().nonnegative(),
  /** Candidates after the symbol, fragment and quote filters that get the day-candle check. */
  max_candidates: z.number().int().positive(),
  /** Pools still feasible after the day-candle check (stage 0) that are searched further. */
  max_feasible_pools: z.number().int().positive(),
  max_feasible_hours_per_pool: z.number().int().positive(),
  max_calls_per_check: z.number().int().positive(),
  max_windows: z.number().int().positive(),
  min_constraints: z.number().int().positive(),
  /** Must be at least 1: the near-miss search reuses data loaded for the doubled tolerances. */
  near_miss_tolerance_factor: z.number().min(1),
  near_miss_min_distance_minutes: z.number().int().nonnegative(),
  display_lag_allowance_s: z.number().int().nonnegative(),
});

export type MethodConfig = z.infer<typeof MethodConfigSchema>;

export const METHOD_CONFIG_PATH = fileURLToPath(new URL('../config/method.json', import.meta.url));

export interface LoadedMethodConfig {
  config: MethodConfig;
  /** SHA-256 (hex) of the exact file bytes. */
  sha256: string;
}

export function loadMethodConfig(path: string = METHOD_CONFIG_PATH): LoadedMethodConfig {
  const bytes = readFileSync(path);
  const config = MethodConfigSchema.parse(JSON.parse(bytes.toString('utf8')));
  return { config, sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** method_version = git tag + config SHA-256 (B8). */
export function methodVersion(tag: string, configSha256: string): string {
  return `${tag}+config.${configSha256.slice(0, 12)}`;
}
