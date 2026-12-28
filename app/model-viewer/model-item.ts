/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2_MIN_SEED,
  CS2Economy,
  CS2EconomyItem,
  CS2Team,
  type CS2ItemAppearance
} from "@ianlucas/cs2-lib";
import { CS2_MODEL_MATERIALS } from "@ianlucas/cs2-lib/model-materials";
import { type ViewerItemInput, toViewerItem } from "~/viewer";
import type { Item, Look } from "./engine/item-model";
import modelFiles from "./model-files.json";

type MeshMaterials = Record<string, Record<string, string[]>>;

const paths: Record<string, string> = modelFiles.paths;
const materials: MeshMaterials = {
  ...(CS2_MODEL_MATERIALS as MeshMaterials),
  ...modelFiles.materials
};

/** The files that make an item, or undefined when it has no model. */
export function getModelItem(item: ViewerItemInput): Item | undefined {
  const economyItem =
    item instanceof CS2EconomyItem ? item : CS2Economy.getById(item.id);
  const published = economyItem.modelPath ?? economyItem.parent?.modelPath;
  if (published === undefined) {
    return undefined;
  }
  const modelPath = paths[published] ?? published;
  return {
    id: economyItem.id,
    isLegacyModel: economyItem.isLegacyModel,
    isTerrorist: economyItem.teams?.includes(CS2Team.T) ?? false,
    materialPath: economyItem.materialPath,
    meshMaterials: materials[modelPath],
    modelPath,
    type: economyItem.type
  };
}

export function getLook(
  item: ViewerItemInput,
  attributes: Record<string, number> = {}
): Look {
  const economyItem =
    item instanceof CS2EconomyItem ? item : CS2Economy.getById(item.id);
  const { seed, statTrak, style, wear }: CS2ItemAppearance = toViewerItem(item);
  return {
    attributes,
    kills: statTrak,
    seed: seed ?? CS2_MIN_SEED,
    style: style ?? 0,
    wear: wear ?? (economyItem.hasWear() ? economyItem.getMinimumWear() : 0)
  };
}
