/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function readSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

function hash(...inputs: string[]) {
  return createHash("sha256").update(inputs.join("")).digest("hex").slice(0, 7);
}

/** Hashes in the names of the translation files, so they can be immutable. */
export function getTranslationHashes() {
  const translationsDir = resolve(process.cwd(), "app/translations");
  return {
    item: hash(
      JSON.parse(readSource("node_modules/@ianlucas/cs2-lib/package.json"))
        .version as string
    ),
    ui: hash(
      ...readdirSync(translationsDir)
        .filter((file) => file.endsWith(".ts") && file !== "index.ts")
        .sort()
        .map((file) => readFileSync(resolve(translationsDir, file), "utf8"))
    )
  };
}
