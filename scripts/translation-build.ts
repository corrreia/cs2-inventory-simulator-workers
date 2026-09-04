/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function getTranslationChecksum() {
  const translationsDir = resolve(process.cwd(), "app/translations");
  const translationContents = readdirSync(translationsDir)
    .filter((file) => file.endsWith(".ts") && file !== "index.ts")
    .sort()
    .map((file) => readFileSync(resolve(translationsDir, file), "utf8"))
    .join("");
  const cs2LibVersion = JSON.parse(
    readFileSync(
      resolve(process.cwd(), "node_modules/@ianlucas/cs2-lib/package.json"),
      "utf8"
    )
  ).version as string;
  return createHash("sha256")
    .update(cs2LibVersion + translationContents)
    .digest("hex")
    .slice(0, 7);
}
