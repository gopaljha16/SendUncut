# SendUncut

Send original files directly from one browser to another. Files are not uploaded, compressed or changed, and every file is checked with SHA-256 after it is saved.

## Run it locally

You need Node.js 24 or newer.

```sh
corepack pnpm install
corepack pnpm signal   # signaling service on http://localhost:8787
corepack pnpm dev      # website on http://localhost:3000
```

Run the last two commands in separate terminals.

## Layout

| Folder | Purpose |
|---|---|
| `apps/web` | Public pages and the transfer page (Next.js static export) |
| `apps/signaling` | Introduces the two browsers; never sees files, names or hashes |
| `packages/transfer-engine` | Connection, transfer, hashing and saving |
| `packages/protocol` | Message formats and validation |
| `tests` | Browser tests with Playwright |

## Test

```sh
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test:signal
corepack pnpm test:protocol
corepack pnpm exec playwright install chromium
corepack pnpm build
node --test "tests/*.test.mjs"
```

The browser tests use the built site, so run `build` after changing code.

## Deploy

The website is static. Build it with:

| Variable | Meaning |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Public HTTPS address of the website, used for canonical links and share images |
| `NEXT_PUBLIC_SIGNAL_URL` | HTTPS address of the signaling service; leave empty when both share one address |

Run the signaling service as a single instance, because invitations live in memory and are lost on a restart:

| Variable | Meaning |
|---|---|
| `NODE_ENV` | Set to `production` |
| `ALLOWED_ORIGINS` | Website addresses allowed to connect, separated by commas |
| `STUN_URLS` | STUN servers you are permitted to use, separated by commas |
| `TRUST_PROXY_HOPS` | Number of proxies in front of the service. If it is 0 behind a proxy, all visitors share one rate limit |
| `MAX_ROOMS` | Most invitations open at once, 500 by default |
| `STATIC_DIR` | Folder of the built website, if this service should serve it |
| `HOST`, `PORT` | Listening address, `127.0.0.1:8787` by default |

`infra/Dockerfile` builds both parts into one image.

### Optional relay

Some networks block direct connections. A TURN relay can carry those transfers, but its traffic costs money, so it is off until you configure it. The sender is asked before it is used.

| Variable | Meaning |
|---|---|
| `RELAY_MONTHLY_GB` | Required. New relay transfers are refused once this much is used or reserved in a calendar month (UTC) |
| `RELAY_USAGE_FILE` | Required. A file that records this month's use. Keep it on storage that survives restarts and deployments |
| `RELAY_MAX_TRANSFER_GB` | Largest transfer the relay accepts, 5 by default |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | Cloudflare Realtime TURN key |
| `TURN_URLS`, `TURN_SECRET` | Or your own TURN server that uses coturn's `use-auth-secret` |

Keep the token and secret on the signaling service only. Never put them in a `NEXT_PUBLIC_` variable.

How the limit works: the whole transfer, plus 15% for overhead, is reserved before access is granted, and the unused part is returned when the transfer ends. The final amount is reported by the browsers. Someone who modifies the page could under-report it or misuse access until it expires, so this limit is not a guaranteed spending cap. Check your provider's usage figures, and set a billing alert there. With your own TURN server, also set its bandwidth limits.

## Known limits

- Both people must keep the page open. There is no offline delivery.
- Without the optional relay, some restrictive networks cannot connect. A connection that started directly cannot switch to the relay later.
- Saving straight to disk needs desktop Chrome or Edge. Other browsers receive the files first and then offer downloads.
- Transfers up to 1 GB have been checked byte for byte. 10 GB and 50 GB transfers between separate networks have not been measured yet.
