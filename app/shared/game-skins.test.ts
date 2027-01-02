/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import { CS2Inventory, CS2Team } from "@ianlucas/cs2-lib";
import { expect, test } from "vitest";
import { SyncAction } from "~/data/sync";
import { loadEconomy } from "~/test-utils";
import { GameSkinChange, applyGameSkins } from "./game-skins";
import { generate } from "./inventory-equipped-v5";
import {
  UserLoadouts,
  applyLoadoutAction,
  getActiveLoadout
} from "./user-loadouts";

loadEconomy();

const EMPTY: UserLoadouts = { activeLoadoutId: null, loadouts: [] };

function ak(paint: number, skin = {}): GameSkinChange {
  return {
    def: 7,
    place: "weapon",
    skin: { paint, seed: 1, wear: 0.2, ...skin },
    team: CS2Team.T
  };
}

function equipped(inventory: CS2Inventory, state: UserLoadouts) {
  return generate(inventory, undefined, getActiveLoadout(state)?.loadout);
}

test("a first pick makes the item and a loadout to see it in", async () => {
  const inventory = new CS2Inventory();
  const state = applyGameSkins(EMPTY, inventory, [
    ak(282, { stattrak: 3 }),
    { def: 507, place: "knife", skin: { paint: 38 }, team: CS2Team.CT },
    { def: 5030, place: "gloves", skin: { paint: 10037 }, team: CS2Team.T }
  ]);
  expect(state.loadouts).toHaveLength(1);
  const game = await equipped(inventory, state);
  expect(game.tWeapons[7]).toMatchObject({
    paint: 282,
    stattrak: 3,
    wear: 0.2
  });
  expect(game.knives[CS2Team.CT]).toMatchObject({ def: 507, paint: 38 });
  expect(game.knives[CS2Team.T]).toBeUndefined();
  expect(game.gloves[CS2Team.T]).toMatchObject({ def: 5030, paint: 10037 });
});

test("trying skins on leaves only the last one", () => {
  const inventory = new CS2Inventory();
  let state = EMPTY;
  for (const paint of [282, 44, 180, 44]) {
    state = applyGameSkins(state, inventory, [ak(paint)]);
  }
  expect(inventory.getAll().map((item) => item.variantIndex)).toEqual([44]);
});

test("trying skins on in one request leaves only the last one too", () => {
  const inventory = new CS2Inventory();
  applyGameSkins(EMPTY, inventory, [ak(282), ak(44)]);
  expect(inventory.getAll().map((item) => item.variantIndex)).toEqual([44]);
});

test("one item serves both sides", async () => {
  const inventory = new CS2Inventory();
  const deagle = { ...ak(37), def: 1 };
  const state = applyGameSkins(EMPTY, inventory, [
    deagle,
    { ...deagle, team: CS2Team.CT }
  ]);
  expect(inventory.size()).toBe(1);
  const game = await equipped(inventory, state);
  expect(game.tWeapons[1].uid).toBe(game.ctWeapons[1].uid);
});

test("what the player made on the site stays, and is used again", () => {
  const inventory = new CS2Inventory();
  let state = applyGameSkins(EMPTY, inventory, [ak(282)]);
  // They give the picked one a name: it is theirs now.
  inventory.edit(0, { nameTag: "Mine" });
  state = applyGameSkins(state, inventory, [ak(44)]);
  expect(inventory.size()).toBe(2);
  // Placed on the site, not by a pick.
  const { id } = state.loadouts[0];
  state = applyLoadoutAction(
    state,
    {
      id,
      item: { type: "inventory", uid: 1 },
      slot: "rifle1",
      team: CS2Team.T,
      type: SyncAction.LoadoutPlace
    },
    { inventory, maxLoadouts: 10 }
  );
  state = applyGameSkins(state, inventory, [ak(180)]);
  expect(inventory.size()).toBe(3);
  applyGameSkins(state, inventory, [ak(44)]);
  expect(inventory.getAll().map(({ uid }) => uid)).toEqual([0, 1]);
});

test("kills already counted are not lost", () => {
  const inventory = new CS2Inventory();
  const state = applyGameSkins(EMPTY, inventory, [ak(282, { stattrak: 9 })]);
  applyGameSkins(state, inventory, [ak(44)]);
  expect(inventory.get(0).statTrak).toBe(9);
});

test("the default look comes back", async () => {
  const inventory = new CS2Inventory();
  let state = applyGameSkins(EMPTY, inventory, [
    ak(282),
    { def: 507, place: "knife", skin: { paint: 38 }, team: CS2Team.T },
    { def: 5030, place: "gloves", skin: { paint: 10037 }, team: CS2Team.T }
  ]);
  state = applyGameSkins(state, inventory, [
    { ...ak(0), skin: null },
    { def: 507, place: "knife", skin: null, team: CS2Team.T },
    { def: 5030, place: "gloves", skin: null, team: CS2Team.T }
  ]);
  const game = await equipped(inventory, state);
  expect(game.tWeapons).toEqual({});
  expect(game.knives).toEqual({});
  expect(game.gloves).toEqual({});
  expect(inventory.size()).toBe(0);
});

test("a weapon outside the loadout, or no loadout in use, is still equipped", async () => {
  const inventory = new CS2Inventory();
  let state = applyGameSkins(EMPTY, inventory, [
    { ...ak(12), def: 64, skin: { paint: 522, wear: 0.2 } }
  ]);
  expect((await equipped(inventory, state)).tWeapons[64].paint).toBe(522);
  state = { ...state, activeLoadoutId: null };
  state = applyGameSkins(state, inventory, [ak(282)]);
  expect((await equipped(inventory, state)).tWeapons[7].paint).toBe(282);
  applyGameSkins(state, inventory, [{ ...ak(0), skin: null }]);
  expect((await equipped(inventory, state)).tWeapons[7]).toBeUndefined();
});

test("a skin that does not exist, or for the other side, is refused", () => {
  const apply = (change: GameSkinChange) => () =>
    applyGameSkins(EMPTY, new CS2Inventory(), [change]);
  expect(apply(ak(999_999))).toThrow();
  expect(apply({ ...ak(282), team: CS2Team.CT })).toThrow();
});
