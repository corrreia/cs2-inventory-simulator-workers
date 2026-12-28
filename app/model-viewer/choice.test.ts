import { CS2_ITEMS, CS2Economy, CS2ItemType, ensure } from "@ianlucas/cs2-lib";
import { english } from "@ianlucas/cs2-lib/translations/english";
import { describe, expect, it } from "vitest";
import { canModelShow, chooseViewer } from "./choice";
import { ModelFailures } from "./failures";

CS2Economy.load({ items: CS2_ITEMS, language: english });

const find = (
  type: CS2ItemType,
  test: (item: (typeof CS2_ITEMS)[number]) => boolean = () => true
) => ensure(CS2_ITEMS.find((item) => item.type === type && test(item))).id;
const weapon = find(CS2ItemType.Weapon, ({ materialPath }) => !!materialPath);
const agent = find(CS2ItemType.Agent);
const hen = find(CS2ItemType.Pet, ({ styleCount }) => !!styleCount);
const sticker = find(CS2ItemType.Sticker);
const both = { canUseEmbed: true, canUseModel: true };

describe("canModelShow", () => {
  it.each([
    ["a weapon", { id: weapon, seed: 5, statTrak: 3, wear: 0.2 }],
    ["a knife", { id: find(CS2ItemType.Melee) }],
    ["gloves", { id: find(CS2ItemType.Gloves) }],
    ["an agent", { id: agent }],
    ["a hen in one of its colors", { id: hen, style: 4 }],
    ["empty slots", { id: weapon, keychains: {}, stickers: {} }]
  ])("shows %s", (_, item) => {
    expect(canModelShow(item)).toBe(true);
  });

  it.each([
    ["stickers", { id: weapon, stickers: { 0: { id: sticker } } }],
    [
      "a charm",
      { id: weapon, keychains: { 0: { id: find(CS2ItemType.Keychain) } } }
    ],
    ["patches", { id: agent, patches: { 0: find(CS2ItemType.Patch) } }],
    ["a name tag", { id: weapon, nameTag: "csrs" }],
    ["a hen's pattern", { id: hen, seed: 7 }],
    [
      "a young hen",
      { id: hen, upgradeLevel: CS2Economy.getById(hen).getUpgradeLevels()[0] }
    ],
    ["a sticker alone", { id: sticker }],
    ["a music kit", { id: find(CS2ItemType.MusicKit) }]
  ])("leaves %s to the original viewer", (_, item) => {
    expect(canModelShow(item)).toBe(false);
  });
});

describe("chooseViewer", () => {
  const plain = { id: weapon };
  const stickered = { id: weapon, stickers: { 0: { id: sticker } } };

  it("prefers ours, then the original, then the image", () => {
    expect(chooseViewer(plain, both)).toBe("model");
    expect(chooseViewer(stickered, both)).toBe("embed");
    expect(chooseViewer(plain, { ...both, canUseModel: false })).toBe("embed");
    expect(
      chooseViewer(plain, { canUseEmbed: false, canUseModel: false })
    ).toBe("image");
  });

  it("doesn't need the original viewer to be up", () => {
    const own = { canUseEmbed: false, canUseModel: true };
    expect(chooseViewer(plain, own)).toBe("model");
    expect(chooseViewer(stickered, own)).toBe("image");
  });
});

it("gives up on one item, or on all without WebGL", () => {
  const failures = new ModelFailures();
  let calls = 0;
  failures.subscribe(() => calls++);
  failures.reportItem(1);
  expect([failures.canShow(1), failures.canShow(2)]).toEqual([false, true]);
  failures.reportUnavailable();
  expect(failures.canShow(2)).toBe(false);
  expect(calls).toBe(2);
});
