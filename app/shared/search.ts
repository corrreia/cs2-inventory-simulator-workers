/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2EconomyItem } from "@ianlucas/cs2-lib";

/** Whether every word of `query` is in one of the item's names. */
export function matchesSearch(
  { alternateName, name, nameTag }: CS2EconomyItem & { nameTag?: string },
  query: string
) {
  const names = [name, alternateName, nameTag]
    .filter((value) => value !== undefined)
    .map((value) => value.toLocaleLowerCase());
  return query
    .toLocaleLowerCase()
    .split(" ")
    .every((word) => names.some((value) => value.includes(word)));
}
