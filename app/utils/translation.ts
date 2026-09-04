/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { clientGlobals, isServerContext, serverGlobals } from "../globals";

export function getSystemTranslation(key: string, language?: string) {
  const translations = isServerContext
    ? (serverGlobals.systemTranslationByLanguage[language ?? "english"] ??
      serverGlobals.systemTranslationByLanguage.english)
    : clientGlobals.systemTranslationMap;
  return translations[key];
}
