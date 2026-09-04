/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CS2ItemTranslationMap } from "@ianlucas/cs2-lib";
import { env } from "cloudflare:workers";

let englishTranslation: Promise<CS2ItemTranslationMap> | undefined;

async function fetchItemTranslation(request: Request, language: string) {
  const url = new URL(
    `/translations/${language}.${__TRANSLATION_CHECKSUM__}.json`,
    request.url
  );
  const response = await env.ASSETS.fetch(url);
  if (!response.ok) {
    throw new Error(
      `Unable to load ${language} translations: HTTP ${response.status}.`
    );
  }
  return (
    (await response.json()) as {
      itemTranslationMap: CS2ItemTranslationMap;
    }
  ).itemTranslationMap;
}

export function loadItemTranslation(request: Request, language: string) {
  // English is required by every isolate and remains cached. Other maps can be
  // many megabytes each, so never retain them after an explicit API request.
  if (language !== "english") {
    return fetchItemTranslation(request, language);
  }
  englishTranslation ??= fetchItemTranslation(request, language).catch(
    (error) => {
      englishTranslation = undefined;
      throw error;
    }
  );
  return englishTranslation;
}
