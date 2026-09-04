/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { CS2ItemTranslationMap } from "@ianlucas/cs2-lib";
import { english as systemEnglish } from "~/translations/english";
import { serverGlobals } from "./globals";

export type SystemTranslationByLanguage = Record<
  string,
  Record<string, string>
>;
export type SystemTranslationTokens = keyof typeof systemEnglish;

export function setupTranslation(itemEnglish: CS2ItemTranslationMap) {
  serverGlobals.systemTranslationByLanguage = { english: systemEnglish };
  serverGlobals.itemTranslationByLanguage = { english: itemEnglish };
}
