# Self-hosting on Cloudflare Workers

The site runs as a React Router application on Cloudflare Workers. It uses Workers Static Assets for media, Cloudflare D1 for durable data, Drizzle for SQL access, signed cookies for sessions, and Workers Rate Limiting bindings for public mutation endpoints.

No Cron Triggers, Queues, KV namespaces, or always-running background processes are required.

## Prerequisites

- Node.js 24 or later
- A Cloudflare account
- Wrangler authentication (`npx wrangler login`)
- A Steam Web API key

## Local development

1. Install dependencies:

   ```sh
   npm install
   ```

2. Create `.dev.vars`:

   ```dotenv
   SESSION_SECRET="replace-with-a-long-random-value"
   STEAM_API_KEY="your-steam-web-api-key"
   ```

3. Apply and seed the local D1 database:

   ```sh
   npm run db:migrate:local
   npm run db:seed:local
   ```

4. Start the Workers-runtime development server:

   ```sh
   npm run dev
   ```

Local D1 data is stored under `.wrangler/` and is not committed.

## 3D models

The 3D viewer reads Valve's models and textures through `/models/*`, a read-only route over the R2 bucket bound as `MODELS` (`cs2-inventory-models`). The bucket stays private: it needs no public URL. This repository has none of those files, and the site works without them, using the original project's viewer.

To fill a bucket, extract the files from your own copy of the game:

1. Create it with `npx wrangler r2 bucket create cs2-inventory-models`.
2. Run the extraction scripts of [cs2-lib](https://github.com/ianlucas/cs2-lib) and upload the `animations`, `materials`, `models` and `textures` folders of its output under the same names. Agents in the loadout use smaller copies, in `models/512`.
3. Produce the painting code and the StatTrak counter as described in [`prototipo-3d/README.md`](../prototipo-3d/README.md) (in Portuguese), and upload them to `shaders/v1`.

Files are cached for a year, so give changed ones a new name. To read the real bucket during local development, add `"remote": true` to the binding.

## Cloudflare setup and deployment

1. Create the D1 database once:

   ```sh
   npx wrangler d1 create cs2-inventory-simulator
   ```

   If Wrangler asks you to add the returned `database_id` to `wrangler.jsonc`, do so for your deployment. The checked-in configuration intentionally does not contain an account-specific ID.

2. Configure required secrets:

   ```sh
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put STEAM_API_KEY
   ```

3. Set `STEAM_CALLBACK_URL` in `wrangler.jsonc` to the deployed callback URL.

4. Apply and seed D1:

   ```sh
   npm run db:migrate:remote
   npm run db:seed:remote
   ```

5. Deploy:

   ```sh
   npm run deploy
   ```

The build generates per-language JSON under `public/translations/` and item prices under `public/economy-prices/`. These generated files and the checked-in media under `public/` are uploaded as Workers Static Assets and are not part of the Worker script bundle.

## Migrating an existing PostgreSQL installation

Export the supported tables before the final cutover:

```sh
DATABASE_URL="postgres://..." npm run db:export-postgres
```

This creates:

- `drizzle/import.json`
- `drizzle/import.json.manifest.json`

The exporter rejects rows that exceed D1's 2 MB row limit. The manifest records row counts and a deterministic hash of user inventories.

Import into an empty, migrated D1 database during a maintenance window. Use an API token with D1 Write permission:

```sh
CLOUDFLARE_ACCOUNT_ID="..." \
CLOUDFLARE_API_TOKEN="..." \
D1_DATABASE_ID="..." \
npm run db:import-d1
```

The importer uses parameterized D1 API batches, verifies every inserted row, and checks final table counts against the manifest. Smoke-test the documented API endpoints before reopening writes.

The exporter intentionally omits the removed projection, economy-price, API-cache, and rate-limit tables.

## Runtime configuration

There is no admin interface. Runtime rules remain in the `Rule` table. `npm run db:seed:remote` inserts missing defaults without overwriting administrator changes.

API credentials remain in `ApiCredential`. Existing API scopes and endpoint contracts are documented in [api.md](./api.md).
