import { CS2_ITEMS, CS2Economy, CS2ItemType } from "@ianlucas/cs2-lib";
import { english } from "@ianlucas/cs2-lib/translations/english";
import { expect, it } from "vitest";
import { filterSkins, getSkins } from "./catalog";
import { getLook, getModelItem } from "./model-item";

CS2Economy.load({ items: CS2_ITEMS, language: english });
const skins = getSkins();
const all = skins.flatMap(({ item, phases }) =>
  phases.length > 0 ? phases : [item]
);

it("lists every weapon, knife, glove, agent and chicken once", () => {
  const types = [
    CS2ItemType.Weapon,
    CS2ItemType.Melee,
    CS2ItemType.Gloves,
    CS2ItemType.Agent,
    CS2ItemType.Pet
  ] as string[];
  const expected = CS2_ITEMS.filter(
    ({ imagePath, type }) => types.includes(type) && imagePath !== undefined
  );
  expect(all.map(({ id }) => id).sort()).toEqual(
    expected.map(({ id }) => id).sort()
  );
});

it("keeps the phases of a finish together", () => {
  const doppler =
    skins.find(({ item }) => item.name === "★ Karambit | Doppler") ??
    skins.find(({ item }) => item.name === "Karambit | Doppler");
  expect(doppler?.phases.length).toBeGreaterThan(4);
});

it("searches everywhere, ignoring case and accents", () => {
  const options = { category: CS2ItemType.Pet, group: "x" } as const;
  const found = filterSkins(skins, { ...options, search: " ák-47  RED " });
  expect(found.length).toBeGreaterThan(0);
  expect(found.every(({ item }) => /ak-47.*red/i.test(item.name))).toBe(true);
  expect(filterSkins(skins, { ...options, search: " " })).toEqual([]);
});

it("finds a model and its materials for everything it lists", () => {
  const missing = all.filter((item) => {
    const model = getModelItem(item);
    return model === undefined || model.meshMaterials === undefined;
  });
  expect(missing.map(({ name }) => name)).toEqual([]);
});

it("uses an item's own wear, or the least it can have", () => {
  const redline = all.find(({ name }) => name === "AK-47 | Redline");
  expect(redline).toBeDefined();
  if (redline !== undefined) {
    expect(getLook(redline)).toMatchObject({ seed: 1, wear: 0.1 });
    expect(
      getLook({ id: redline.id, seed: 9, statTrak: 4, wear: 0.3 })
    ).toEqual({ attributes: {}, kills: 4, seed: 9, style: 0, wear: 0.3 });
  }
});
