/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "~": path.join(import.meta.dirname, "app") }
  },
  plugins: [
    cloudflareTest(async () => ({
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(
            path.join(import.meta.dirname, "drizzle/migrations")
          )
        }
      },
      wrangler: { configPath: "./wrangler.jsonc" }
    }))
  ],
  test: {
    include: ["test/**/*.worker.test.ts"],
    setupFiles: ["./test/apply-migrations.worker.ts"]
  }
});
