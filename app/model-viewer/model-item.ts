/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2_MIN_KEYCHAIN_SEED,
  CS2_MIN_SEED,
  CS2Economy,
  CS2EconomyItem,
  CS2Team,
  type CS2ItemAppearance
} from "@ianlucas/cs2-lib";
import { CS2_MODEL_MATERIALS } from "@ianlucas/cs2-lib/model-materials";
import { type ViewerItemInput, toViewerItem } from "~/viewer";
import type { CharmLook } from "./engine/charm";
import type { Item, Look } from "./engine/item-model";
import modelFiles from "./model-files.json";

type MeshMaterials = Record<string, Record<string, string[]>>;

const paths: Record<string, string> = modelFiles.paths;
const materials: MeshMaterials = {
  ...(CS2_MODEL_MATERIALS as MeshMaterials),
  ...modelFiles.materials
};

const getEconomyItem = (item: ViewerItemInput) =>
  item instanceof CS2EconomyItem ? item : CS2Economy.getById(item.id);

/** What each kind of item is to the engine; the rest have no model. */
function getType(item: CS2EconomyItem): string | undefined {
  if (item.isStickerSlab() || item.isKeychain()) {
    return "keychain";
  }
  if (item.isPet() || item.isChickenEgg()) {
    return "pet";
  }
  return item.isWeapon() ||
    item.isMelee() ||
    item.isGloves() ||
    item.isAgent() ||
    item.isSticker() ||
    item.isPatch() ||
    item.isChickenFeed()
    ? item.type
    : undefined;
}

/** The files that make an item, or undefined when it has no model. */
export function getModelItem(item: ViewerItemInput): Item | undefined {
  const economyItem = getEconomyItem(item);
  const type = getType(economyItem);
  const published = economyItem.modelPath ?? economyItem.parent?.modelPath;
  if (type === undefined || (published === undefined && type !== "patch")) {
    return undefined;
  }
  const modelPath =
    published === undefined ? "" : (paths[published] ?? published);
  return {
    id: economyItem.id,
    isLegacyModel: economyItem.isLegacyModel,
    isTerrorist: economyItem.teams?.includes(CS2Team.T) ?? false,
    materialPath: economyItem.materialPath,
    meshMaterials: materials[modelPath],
    modelPath,
    type
  };
}

function getCharm(
  item: CS2EconomyItem,
  seed: number | undefined,
  position?: CharmLook["position"]
): CharmLook | undefined {
  const { displayedStickerId, parent } = item;
  const published = item.modelPath ?? parent?.modelPath;
  if (published === undefined) {
    return undefined;
  }
  const sticker =
    displayedStickerId === undefined
      ? undefined
      : CS2Economy.getById(displayedStickerId);
  return {
    materialPath: item.materialPath?.endsWith(".vmat.json")
      ? item.materialPath
      : undefined,
    modelPath: paths[published] ?? published,
    position,
    seed: seed ?? item.previewSeed ?? CS2_MIN_KEYCHAIN_SEED,
    sticker:
      sticker?.materialPath === undefined
        ? undefined
        : {
            color: item.rarityColor,
            id: sticker.variantIndex ?? sticker.id,
            materialPath: sticker.materialPath,
            name: sticker.name.replace(/^[^|]*\| /, "")
          }
  };
}

export function getLook(
  item: ViewerItemInput,
  attributes: Record<string, number> = {}
): Look {
  const economyItem = getEconomyItem(item);
  const {
    keychains,
    nameTag,
    patches,
    seed,
    statTrak,
    stickers,
    style,
    upgradeLevel,
    wear
  }: CS2ItemAppearance = toViewerItem(item);
  const [keychain] = Object.values(keychains ?? {});
  return {
    attributes,
    charm:
      getType(economyItem) === "keychain"
        ? getCharm(economyItem, seed)
        : keychain &&
          getCharm(
            CS2Economy.getById(keychain.id),
            keychain.seed,
            keychain.x === undefined &&
              keychain.y === undefined &&
              keychain.z === undefined
              ? undefined
              : { x: keychain.x ?? 0, y: keychain.y ?? 0, z: keychain.z ?? 0 }
          ),
    kills: statTrak,
    level: upgradeLevel,
    nameTag,
    patches: Object.fromEntries(
      Object.entries(patches ?? {}).flatMap(([slot, id]) => {
        const { materialPath } = CS2Economy.getById(id);
        return materialPath === undefined ? [] : [[slot, materialPath]];
      })
    ),
    pattern: seed,
    seed: seed ?? CS2_MIN_SEED,
    stickers: Object.entries(stickers ?? {}).flatMap(([slot, sticker]) => {
      const { materialPath } = CS2Economy.getById(sticker.id);
      return materialPath === undefined
        ? []
        : {
            materialPath,
            rotation: sticker.rotation ?? 0,
            schema: sticker.schema ?? Number(slot),
            wear: sticker.wear ?? 0,
            x: sticker.x ?? 0,
            y: sticker.y ?? 0
          };
    }),
    style: style ?? 0,
    wear: wear ?? (economyItem.hasWear() ? economyItem.getMinimumWear() : 0)
  };
}
