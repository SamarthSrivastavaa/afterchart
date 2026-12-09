# Deploying the backend (T07)

Render Starter web service with a persistent disk (PLAN.md B2, B4).

## One-time setup

1. Render dashboard → **New** → **Web Service** → connect the GitHub repo.
2. Settings:
   - **Region:** Singapore.
   - **Root directory:** `backend`
   - **Runtime:** Node. `backend/.node-version` pins 22.20.0 (any 22.x from 22.18 works; the backend runs TypeScript directly). Setting `NODE_VERSION=22.20.0` in the environment does the same.
   - **Build command:** `npm ci` (exactly: not `npm install`, and not `--omit=optional`, which would drop sharp's native Linux binary; the server refuses to start without it)
   - **Start command:** `npm start`
   - **Instance type:** Starter (no spin-down). Pay for December up front.
   - **Health check path:** `/health`
3. **Disks** → add a disk: mount path `/var/data`, size 1 GB.
4. **Environment** (values from your local `backend/.env`; names in `/.env.example`):
   - `COINGECKO_API_KEY`
   - `DB_PATH=/var/data/afterchart.db`
   - `METHOD_TAG=untagged` (set to `method-v1.0.0` at the freeze)
   - `CREDIT_FLOOR=50000`
   - `TRUSTED_PROXY_HOPS=1` (proxies that append to X-Forwarded-For; see the check below)
   - `SOLANA_DEVNET_RPC_URL`, `SOLANA_MAINNET_RPC_URL`
   - `SAMPLE_CHECK_IDS` (later, T25): the three sample check ids, comma-separated, in display order. Unset, `/v1/samples` returns an empty list.
5. **Secret Files** → add `vision.json` with the Google service-account JSON, then set `GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/vision.json`.
6. Deploy.

## Check (T07 acceptance)

```powershell
$API = 'https://<your-service>.onrender.com'
curl.exe -s "$API/health"        # 200, "commit" equals the deployed git commit
curl.exe -s "$API/health/deep"   # 200, coingecko.plan shows the plan
git log -1 --format=%H -- backend   # compare with "commit"
```

With the root directory set to `backend`, Render skips auto-deploys for commits that touch nothing under `backend/`, so compare with the last commit that changed `backend/`, not `HEAD`. A service with a disk has no zero-downtime deploys: expect a few seconds of 5xx during each deploy (the monitor's "two consecutive failures" rule allows for this).

Paste both outputs into `docs/decisions/<date>.md`.

**Client-IP check (T20, Q25).** From one machine, send 21 checks with a different forged header each time; the 21st must answer 429:

```powershell
1..21 | % { curl.exe -s -o NUL -w "%{http_code} " -H "X-Forwarded-For: 10.9.$_.1" -F "image=@any.png" "$API/v1/checks" }
```

If all 21 pass, raise `TRUSTED_PROXY_HOPS` by one and repeat. Also add `TRUSTED_PROXY_HOPS=1` to `/.env.example` (the assistant can no longer read that file).

## At the freeze (T40)

- At the freeze, Dec 13, 18:00 IST (B4): Settings → **Auto-Deploy: No**. After the freeze, deploy only by manual deploys of the tag.
