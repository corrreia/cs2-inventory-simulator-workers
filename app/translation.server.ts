/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as languages from "~/translations";
import { serverGlobals } from "./globals";

export type SystemTranslationByLanguage = Record<
  string,
  Record<string, string>
>;
export type SystemTranslationTokens = keyof (typeof languages)["english"];

export function setupTranslation() {
  // As in the files the browser loads, English fills what a language lacks.
  serverGlobals.systemTranslationByLanguage = Object.fromEntries(
    Object.entries(languages).map(([language, map]) => [
      language,
      { ...languages.english, ...map }
    ])
  );
}
