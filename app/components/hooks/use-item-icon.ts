/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2InventoryItem } from "@ianlucas/cs2-lib";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { getIconKey } from "~/model-viewer/icon-key";
import { itemIcons } from "~/model-viewer/icons.client";
import { noop } from "~/shared/misc";
import type { ViewerItemInput } from "~/viewer";

const getServerUrl = () => undefined;

/** A picture of the item as it is, when its image from the game isn't enough. */
export function useItemIcon(item: ViewerItemInput, enabled = true) {
  // Editing an inventory item changes it in place.
  const editedAt =
    item instanceof CS2InventoryItem ? item.updatedAt : undefined;
  const key = useMemo(
    () => (enabled ? getIconKey(item) : undefined),
    [enabled, item, editedAt]
  );
  const [element, setElement] = useState<Element | null>(null);
  const url = useSyncExternalStore(
    useCallback(
      (listener: () => void) =>
        key === undefined || element === null
          ? noop
          : itemIcons.watch(key, item, element, listener),
      [key, element]
    ),
    () => (key === undefined ? undefined : itemIcons.getUrl(key)),
    getServerUrl
  );
  return { ref: setElement, url };
}
