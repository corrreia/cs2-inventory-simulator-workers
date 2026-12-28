/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Economy, CS2EconomyItem } from "@ianlucas/cs2-lib";
import {
  type ViewerItemInput,
  getViewerItemKind,
  toViewerItem
} from "~/viewer";

/** Our own viewer, the original project's in an iframe, or a still image. */
export type ItemViewer = "model" | "embed" | "image";

const MODEL_KINDS: ReadonlySet<string> = new Set([
  "agent",
  "gloves",
  "melee",
  "pet",
  "weapon"
]);

const isEmpty = (value: object | undefined) =>
  value === undefined || Object.keys(value).length === 0;

/**
 * Whether our viewer draws everything this item has. Stickers, charms, patches
 * and name tags aren't done yet. Neither is how the game turns a chicken's
 * pattern into its plumage, nor the size of a young one.
 */
export function canModelShow(item: ViewerItemInput): boolean {
  const kind = getViewerItemKind(item);
  if (kind === undefined || !MODEL_KINDS.has(kind)) {
    return false;
  }
  const { keychains, nameTag, patches, seed, stickers, upgradeLevel } =
    toViewerItem(item);
  if (
    !isEmpty(stickers) ||
    !isEmpty(keychains) ||
    !isEmpty(patches) ||
    nameTag !== undefined
  ) {
    return false;
  }
  if (kind !== "pet") {
    return true;
  }
  const economyItem =
    item instanceof CS2EconomyItem ? item : CS2Economy.getById(item.id);
  return (
    seed === undefined &&
    (upgradeLevel === undefined ||
      upgradeLevel === economyItem.getDefaultUpgradeLevel())
  );
}

/** Which viewer shows an item: ours when it can, else the original, else none. */
export function chooseViewer(
  item: ViewerItemInput,
  {
    canUseEmbed,
    canUseModel
  }: {
    /** The original viewer is available and supports the item. */
    canUseEmbed: boolean;
    /** Our viewer works in this browser and hasn't failed on the item. */
    canUseModel: boolean;
  }
): ItemViewer {
  if (canUseModel && canModelShow(item)) {
    return "model";
  }
  return canUseEmbed ? "embed" : "image";
}
