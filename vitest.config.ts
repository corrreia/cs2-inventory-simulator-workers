/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default mergeConfig(
  viteConfig,
  defineConfig({
    resolve: {
      alias: {
        "cloudflare:workers": fileURLToPath(
          new URL("./test/cloudflare-workers.ts", import.meta.url)
        )
      }
    },
    test: {
      environment: "happy-dom",
      include: ["app/**/*.test.ts", "app/**/*.test.tsx"],
      setupFiles: ["./test/setup.ts"]
    }
  })
);
