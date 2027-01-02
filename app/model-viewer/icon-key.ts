/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  type ViewerItemInput,
  type ViewerItemKind,
  getViewerItemKind,
  toViewerItem
} from "~/viewer";

const ICON_KINDS: ReadonlySet<ViewerItemKind | undefined> = new Set([
  "keychain",
  "melee",
  "pet",
  "weapon"
] as const);

/**
 * What tells one drawn icon from another, or undefined when the item looks like
 * its image: those already come clean, in each wear.
 */
export function getIconKey(item: ViewerItemInput): string | undefined {
  if (!ICON_KINDS.has(getViewerItemKind(item))) {
    return undefined;
  }
  const { id, keychains, nameTag, seed, stickers, style, upgradeLevel, wear } =
    toViewerItem(item, { wearFractionDigits: 2 });
  const custom = { keychains, nameTag, seed, stickers, style, upgradeLevel };
  return Object.values(custom).some(
    (value) =>
      value !== undefined &&
      (typeof value !== "object" || Object.keys(value).length > 0)
  )
    ? JSON.stringify({ id, ...custom, wear })
    : undefined;
}
