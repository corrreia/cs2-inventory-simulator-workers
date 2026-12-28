/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Economy, CS2_ITEMS } from "@ianlucas/cs2-lib";

/** The bucket's route, which holds the images as well as the models. */
const DEFAULT_ASSETS_BASE_URL = "/models";

const NO_COLLECTION_IMAGE = "/images/collection.svg";
/** Collections whose image the game's files don't have. */
const WITHOUT_IMAGE = [
  "set_community_37_b3271354",
  "set_timed_drops_achroma_600ef1cf",
  "set_timed_drops_exuberant_e6418b25"
];

export function setAssetsBaseUrl(url?: string) {
  CS2Economy.baseUrl = url ?? DEFAULT_ASSETS_BASE_URL;
}

/** Both the server and the browser draw images: neither may use the default. */
export function loadEconomy(
  language: Parameters<typeof CS2Economy.load>[0]["language"]
) {
  CS2Economy.load({ items: CS2_ITEMS, language });
}

export function replaceMissingImage(url: string) {
  return WITHOUT_IMAGE.some((name) => url.includes(name))
    ? NO_COLLECTION_IMAGE
    : url;
}

setAssetsBaseUrl();
