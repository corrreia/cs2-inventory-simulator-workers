/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { languageNames } from "../app/data/languages";
import { getTranslationChecksum } from "./translation-build";

const outputDirectory = resolve(process.cwd(), "public/translations");
const checksum = getTranslationChecksum();
await rm(outputDirectory, { force: true, recursive: true });
await mkdir(outputDirectory, { recursive: true });

for (const language of languageNames) {
  const itemModule = (await import(
    pathToFileURL(
      resolve(
        process.cwd(),
        `node_modules/@ianlucas/cs2-lib/dist/translations/${language}.mjs`
      )
    ).href
  )) as Record<string, Record<string, string>>;
  const systemModule = (await import(
    pathToFileURL(resolve(process.cwd(), `app/translations/${language}.ts`))
      .href
  )) as Record<string, Record<string, string>>;
  const itemTranslationMap = itemModule[language];
  const systemTranslationMap = systemModule[language];
  if (!itemTranslationMap || !systemTranslationMap) {
    throw new Error(`Missing translations for ${language}.`);
  }
  await writeFile(
    resolve(outputDirectory, `${language}.${checksum}.json`),
    JSON.stringify({ itemTranslationMap, systemTranslationMap })
  );
}

console.log(
  `Wrote ${languageNames.length} static translation files with checksum ${checksum}.`
);
