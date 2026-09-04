import { applyD1Migrations, env } from "cloudflare:test";

type Migrations = Parameters<typeof applyD1Migrations>[1];
const testEnv = env as typeof env & { TEST_MIGRATIONS: Migrations };
await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
