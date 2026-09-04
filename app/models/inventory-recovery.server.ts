/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2InventoryLoadChanges } from "@ianlucas/cs2-lib";

export function hasInventoryLoadChanges(
  changes: CS2InventoryLoadChanges | undefined
): changes is CS2InventoryLoadChanges {
  return (
    changes !== undefined &&
    (changes.migratedFrom !== undefined ||
      changes.dropped.length > 0 ||
      changes.repairedUids.length > 0)
  );
}
