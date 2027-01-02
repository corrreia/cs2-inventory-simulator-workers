import { CS2_ITEMS, CS2Economy, CS2ItemType, ensure } from "@ianlucas/cs2-lib";
import { english } from "@ianlucas/cs2-lib/translations/english";
import { describe, expect, it } from "vitest";
import { getViewerItemKind } from "~/viewer";
import { ModelFailures } from "./failures";
import { getIconKey } from "./icon-key";
import { getLook, getModelItem } from "./model-item";

CS2Economy.load({ items: CS2_ITEMS, language: english });

const find = (
  type: CS2ItemType,
  test: (item: (typeof CS2_ITEMS)[number]) => boolean = () => true
) => ensure(CS2_ITEMS.find((item) => item.type === type && test(item))).id;
const weapon = find(CS2ItemType.Weapon, ({ materialPath }) => !!materialPath);
const sticker = find(CS2ItemType.Sticker, ({ materialPath }) => !!materialPath);
const charm = find(CS2ItemType.Keychain, ({ modelPath }) => !!modelPath);

describe("getModelItem", () => {
  it("has a model for every item that isn't shown as an image", () => {
    const broken = CS2Economy.itemsAsArray.filter(
      (item) =>
        (getViewerItemKind(item) !== undefined) !==
        (getModelItem(item) !== undefined)
    );
    expect(broken.map(({ id, name }) => `${id} ${name}`)).toEqual([]);
  });

  it("leaves what has no model to its image", () => {
    expect(getModelItem({ id: find(CS2ItemType.MusicKit) })).toBeUndefined();
    expect(getModelItem({ id: find(CS2ItemType.Container) })).toBeUndefined();
    expect(getModelItem({ id: find(CS2ItemType.Graffiti) })).toBeUndefined();
  });
});

describe("getLook", () => {
  it("keeps where each sticker goes", () => {
    const { stickers } = getLook({
      id: weapon,
      stickers: { 0: { id: sticker }, 2: { id: sticker, schema: 1, x: 0.1 } }
    });
    expect(stickers.map(({ schema, x }) => [schema, x])).toEqual([
      [0, 0],
      [1, 0.1]
    ]);
  });

  it("only places a charm where it was asked to be", () => {
    const look = (keychain: object) =>
      getLook({ id: weapon, keychains: { 0: { id: charm, ...keychain } } });
    expect(look({}).charm?.position).toBeUndefined();
    expect(look({ x: 1 }).charm?.position).toEqual({ x: 1, y: 0, z: 0 });
  });
});

describe("getIconKey", () => {
  it("only draws what the game's image doesn't show", () => {
    expect(getIconKey({ id: weapon })).toBeUndefined();
    expect(getIconKey({ id: weapon, wear: 0.2 })).toBeUndefined();
    expect(getIconKey({ id: sticker })).toBeUndefined();
    expect(getIconKey({ id: weapon, seed: 5 })).toBeDefined();
    expect(
      getIconKey({ id: weapon, stickers: { 0: { id: sticker } } })
    ).toBeDefined();
  });
});

describe("ModelFailures", () => {
  it("gives up on one item, or on all without WebGL", () => {
    const failures = new ModelFailures();
    let calls = 0;
    const stop = failures.subscribe(() => calls++);
    failures.reportItem(5);
    expect([failures.canShow(5), failures.canShow(6)]).toEqual([false, true]);
    failures.reportUnavailable();
    expect(failures.canShow(6)).toBe(false);
    stop();
    failures.reportItem(7);
    expect(calls).toBe(2);
  });
});
