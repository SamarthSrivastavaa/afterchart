import { serve } from '@hono/node-server';
import { createCoinGecko } from './coingecko.ts';
import { commitOf, loadEnv, loadMethodConfig } from './config.ts';
import { getCheckById, openDb } from './db.ts';
import { assertSharpPinned, assertTessdataPinned, createTesseractOcr, imageCropper, OCR_ENGINE, sharpInfo, tesseractRecognizer } from './ocr.ts';
import { createSolana } from './receipts.ts';
import { createSnapshotter, restoreSnapshot } from './snapshot.ts';
import { createApp } from './server.ts';
import { PARSERS } from './sources/index.ts';

const env = loadEnv();
assertSharpPinned(); // the pinned native libvips, never the WebAssembly fallback
assertTessdataPinned(); // the bundled OCR model, unchanged
// A host whose disk is wiped on restart (Render free): bring the last snapshot back before opening the database.
const snapshotCfg =
  env.SNAPSHOT_GITHUB_REPO && env.SNAPSHOT_GITHUB_TOKEN
    ? { repo: env.SNAPSHOT_GITHUB_REPO, token: env.SNAPSHOT_GITHUB_TOKEN, path: env.SNAPSHOT_PATH }
    : null;
if (snapshotCfg) await restoreSnapshot({ cfg: snapshotCfg, dbPath: env.DB_PATH });
const db = openDb(env.DB_PATH);
if (snapshotCfg) {
  const snapshotter = createSnapshotter({ cfg: snapshotCfg });
  snapshotter.start(db);
  // A redeploy sends SIGTERM: save what changed since the last tick before the process ends.
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sig, () => {
      void snapshotter.flush(db).finally(() => process.exit(0));
    });
  }
}
const cg = createCoinGecko({ apiKey: env.COINGECKO_API_KEY, baseUrl: env.COINGECKO_BASE_URL, db });
const method = loadMethodConfig();
// tesseract.js with the bundled model: no credentials, no network (Q42).
const vision = createTesseractOcr({ recognizer: tesseractRecognizer() });
for (const id of env.SAMPLE_CHECK_IDS) {
  if (!getCheckById(db, id)) console.warn(`SAMPLE_CHECK_IDS: no stored check ${id}; /v1/samples skips it`);
}
if (env.TEST_DATA_TIMEOUT) console.warn('TEST FLAG: TEST_DATA_TIMEOUT: every check ends "data timeout"; not for real use, and use its own DB_PATH');
const app = createApp({
  commit: commitOf(env),
  methodTag: env.METHOD_TAG,
  method,
  db,
  dbPath: env.DB_PATH,
  cg,
  trustedProxyHops: env.TRUSTED_PROXY_HOPS,
  imageLibrary: sharpInfo(),
  ocrEngine: OCR_ENGINE,
  sampleIds: env.SAMPLE_CHECK_IDS,
  solana: createSolana({ devnetUrl: env.SOLANA_DEVNET_RPC_URL, mainnetUrl: env.SOLANA_MAINNET_RPC_URL ?? null }),
  check: {
    vision,
    cropper: imageCropper, // PNG with Node built-ins; JPEG and WebP with sharp
    parsers: PARSERS,
    creditFloor: env.CREDIT_FLOOR,
    ...(env.TEST_DATA_TIMEOUT ? { testDataTimeout: true } : {}),
  },
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`afterchart backend listening on :${info.port}`);
}) as import('node:http').Server;
// A slow upload may not hold a connection for Node's default 300 s.
server.requestTimeout = 60_000;
