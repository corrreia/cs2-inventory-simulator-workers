/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  type CS2BaseInventoryItem,
  CS2Economy,
  CS2EconomyItem,
  type CS2InventoryItem,
  type CS2ItemAppearance,
  type CS2ItemAppearanceOptions,
  getItemAppearance
} from "@ianlucas/cs2-lib";

export type ViewerItemInput =
  CS2EconomyItem | CS2InventoryItem | CS2BaseInventoryItem;

export type ViewerItemKind =
  | "weapon"
  | "melee"
  | "gloves"
  | "sticker"
  | "stickerSlab"
  | "keychain"
  | "patch"
  | "agent"
  | "pet"
  | "petTool";

function getEconomyItem(item: ViewerItemInput): CS2EconomyItem | undefined {
  return item instanceof CS2EconomyItem ? item : CS2Economy.items.get(item.id);
}

/** Undefined for what has no model: only its image can be shown. */
export function getViewerItemKind(
  item: ViewerItemInput
): ViewerItemKind | undefined {
  const economyItem = getEconomyItem(item);
  if (economyItem === undefined) {
    return undefined;
  }
  if (economyItem.isWeapon()) return "weapon";
  if (economyItem.isMelee()) return "melee";
  if (economyItem.isGloves()) return "gloves";
  if (economyItem.isStickerSlab()) return "stickerSlab";
  if (economyItem.isSticker()) return "sticker";
  if (economyItem.isKeychain()) return "keychain";
  if (economyItem.isPatch()) return "patch";
  if (economyItem.isAgent()) return "agent";
  if (economyItem.isPet()) return "pet";
  if (economyItem.isChickenEgg() || economyItem.isChickenFeed())
    return "petTool";
  return undefined;
}

export function toViewerItem(
  item: ViewerItemInput,
  options?: CS2ItemAppearanceOptions
): CS2ItemAppearance {
  return item instanceof CS2EconomyItem
    ? item.getAppearance(options)
    : getItemAppearance(item, options);
}
