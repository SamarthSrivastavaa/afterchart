import { serve } from '@hono/node-server';
import { createCoinGecko } from './coingecko.ts';
import { commitOf, loadEnv, loadMethodConfig } from './config.ts';
import { openDb } from './db.ts';
import { createApp } from './server.ts';

const env = loadEnv();
const db = openDb(env.DB_PATH);
const cg = createCoinGecko({ apiKey: env.COINGECKO_API_KEY, baseUrl: env.COINGECKO_BASE_URL, db });
const app = createApp({
  commit: commitOf(env),
  methodTag: env.METHOD_TAG,
  method: loadMethodConfig(),
  db,
  dbPath: env.DB_PATH,
  cg,
});

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`afterchart backend listening on :${info.port}`);
});
