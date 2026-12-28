/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  CS2EconomyItem,
  CS2ItemTranslation,
  CS2ItemTranslationMap
} from "@ianlucas/cs2-lib";
import { isValidLanguage } from "~/data/languages";
import { findStaticAsset } from "~/static-assets.server";
import { getTranslationFileName } from "~/translation-files";

export async function loadItemTranslationMap(language: string) {
  const fileName = getTranslationFileName(
    "item",
    language,
    __ITEM_TRANSLATION_HASH__
  );
  const map = await findStaticAsset<CS2ItemTranslationMap>(
    `/translations/${fileName}`
  );
  if (map === undefined) {
    throw new Error(`Missing ${fileName}.`);
  }
  return map;
}

// Falls back to the item's own translation, which is English because that's
// the language the server economy is loaded with. Other maps are many megabytes
// each, so they are never kept after the request.
export async function getItemTranslation(
  item: CS2EconomyItem,
  language: string | undefined
): Promise<CS2ItemTranslation> {
  if (
    language === undefined ||
    language === "english" ||
    !isValidLanguage(language)
  ) {
    return item.language;
  }
  return (await loadItemTranslationMap(language))[item.id] ?? item.language;
}
