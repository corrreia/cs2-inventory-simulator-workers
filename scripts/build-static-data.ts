/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { languageNames } from "../app/data/languages";
import {
  ECONOMY_PRICES_PATH,
  getEconomyPriceShard,
  type EconomyPriceRow,
  type EconomyPriceShard
} from "../app/shared/economy-price-files";
import { getTranslationFileName } from "../app/translation-files";
import { getTranslationHashes } from "./static-data-build";

const PRICE_SNAPSHOT = "app/data/economy-prices-2026-10-14.json";

async function importMap(path: string, language: string) {
  const module = (await import(
    pathToFileURL(resolve(process.cwd(), path)).href
  )) as Record<string, Record<string, unknown>>;
  const map = module[language];
  if (map === undefined) {
    throw new Error(`Missing ${language} in ${path}.`);
  }
  return map;
}

async function recreate(directory: string) {
  const path = resolve(process.cwd(), directory);
  await rm(path, { force: true, recursive: true });
  await mkdir(path, { recursive: true });
  return path;
}

async function buildTranslations() {
  const directory = await recreate("public/translations");
  const hashes = getTranslationHashes();
  for (const language of languageNames) {
    await writeFile(
      resolve(directory, getTranslationFileName("item", language, hashes.item)),
      JSON.stringify(
        await importMap(
          `node_modules/@ianlucas/cs2-lib/dist/translations/${language}.mjs`,
          language
        )
      )
    );
    await writeFile(
      resolve(directory, getTranslationFileName("ui", language, hashes.ui)),
      // What a language doesn't have yet is shown in English.
      JSON.stringify({
        ...(await importMap("app/translations/english.ts", "english")),
        ...(await importMap(`app/translations/${language}.ts`, language))
      })
    );
  }
}

// Splits the price snapshot into small files, so looking up an item doesn't
// load every price into the Worker.
async function buildEconomyPrices() {
  const directory = await recreate(`public${ECONOMY_PRICES_PATH}`);
  const rows = JSON.parse(
    await readFile(resolve(process.cwd(), PRICE_SNAPSHOT), "utf8")
  ) as (EconomyPriceRow & { economyItemId: number })[];
  const shards = new Map<number, EconomyPriceShard>();
  for (const {
    approximate,
    economyItemId,
    exterior,
    price,
    statTrak
  } of rows) {
    const number = getEconomyPriceShard(economyItemId);
    const shard = shards.get(number) ?? {};
    (shard[economyItemId] ??= []).push({
      approximate,
      exterior,
      price,
      statTrak
    });
    shards.set(number, shard);
  }
  for (const [number, shard] of shards) {
    await writeFile(
      resolve(directory, `${number}.json`),
      JSON.stringify(shard)
    );
  }
}

await buildTranslations();
await buildEconomyPrices();
console.log("Wrote the static translation and price files.");
