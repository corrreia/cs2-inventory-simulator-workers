/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2Economy,
  CS2EconomyItem,
  CS2ItemType,
  CS2Team
} from "@ianlucas/cs2-lib";

export const SKIN_CATEGORIES = [
  CS2ItemType.Weapon,
  CS2ItemType.Melee,
  CS2ItemType.Gloves,
  CS2ItemType.Agent,
  CS2ItemType.Pet
] as const;

export type SkinCategory = (typeof SKIN_CATEGORIES)[number];

export interface Skin {
  category: SkinCategory;
  /** "Redline" in "AK-47 | Redline"; undefined for an unpainted weapon. */
  finish?: string;
  /** The weapon, knife or glove; the team of an agent. */
  group?: string | CS2Team;
  item: CS2EconomyItem;
  /** Items with the same name and another paint, such as Doppler phases. */
  phases: CS2EconomyItem[];
  text: string;
}

/** Lowercase and without accents, so "sao" finds "São". */
export function toSearchText(text: string) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isCategory(type: CS2ItemType): type is SkinCategory {
  return (SKIN_CATEGORIES as readonly CS2ItemType[]).includes(type);
}

/** Everything the viewer can show, in the language the economy is loaded in. */
export function getSkins(
  items: Iterable<CS2EconomyItem> = CS2Economy.items.values()
): Skin[] {
  const skins: Skin[] = [];
  const byName = new Map<string, Skin>();
  for (const item of items) {
    const { type: category } = item;
    if (!isCategory(category) || item.imagePath === undefined) {
      continue;
    }
    const isPhase = item.alternateName !== undefined;
    const known = isPhase ? byName.get(item.name) : undefined;
    if (known !== undefined) {
      known.phases.push(item);
      continue;
    }
    const [base, finish] = item.name.split(" | ");
    const isFigure =
      category === CS2ItemType.Agent || category === CS2ItemType.Pet;
    const skin: Skin = {
      category,
      finish: isFigure ? (finish ?? base) : finish,
      group:
        category === CS2ItemType.Agent
          ? item.teams?.includes(CS2Team.T)
            ? CS2Team.T
            : CS2Team.CT
          : category === CS2ItemType.Pet
            ? undefined
            : (item.parent?.name ?? base),
      item,
      phases: isPhase ? [item] : [],
      text: toSearchText(item.name)
    };
    skins.push(skin);
    if (isPhase) {
      byName.set(item.name, skin);
    }
  }
  return skins;
}

/** A search looks everywhere; without one, the category and group decide. */
export function filterSkins(
  skins: Skin[],
  {
    category,
    group,
    search
  }: { category: SkinCategory; group?: string; search: string }
) {
  const words = toSearchText(search).split(/\s+/).filter(Boolean);
  return skins.filter((skin) =>
    words.length > 0
      ? words.every((word) => skin.text.includes(word))
      : skin.category === category &&
        (group === undefined || String(skin.group) === group)
  );
}
