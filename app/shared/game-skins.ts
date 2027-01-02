/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  CS2BaseInventoryItem,
  CS2Economy,
  CS2EconomyItem,
  CS2Inventory,
  CS2InventoryItem,
  CS2ItemType,
  CS2Team,
  CS2_WEAR_FACTOR,
  assert,
  ensure
} from "@ianlucas/cs2-lib";
import {
  LoadoutItem,
  LoadoutTeam,
  createDefaultLoadout,
  findItemSlot,
  getLoadoutEntries,
  getLoadoutItem,
  importEquipped,
  isGridSlot,
  isUsableByTeam,
  place,
  resetSlot,
  resetSlotFinish
} from "./loadout";
import {
  UserLoadout,
  UserLoadouts,
  getActiveLoadout,
  getLoadoutsUsingItem
} from "./user-loadouts";

const GAME_LOADOUT_NAME = "CS2";
// Those of CS2_WEAR_FACTOR.
const WEAR_DIGITS = 6;

const PLACE_TYPES = {
  gloves: CS2ItemType.Gloves,
  knife: CS2ItemType.Melee,
  weapon: CS2ItemType.Weapon
} as const;

/** A skin picked in the game for one side, or its default look (`skin: null`). */
export interface GameSkinChange {
  /** The weapon's definition index. */
  def: number;
  place: keyof typeof PLACE_TYPES;
  skin: {
    paint: number;
    seed?: number;
    /** Kills counted so far. Absent when the item is not StatTrak. */
    stattrak?: number;
    wear?: number;
  } | null;
  team: LoadoutTeam;
}

// For the default look any finish of the weapon does: it only says which slot.
function findEconomyItem({ def, place, skin }: GameSkinChange) {
  return ensure(
    CS2Economy.itemsAsArray.find(
      (item) =>
        item.type === PLACE_TYPES[place] &&
        item.definitionIndex === def &&
        (skin === null || (item.variantIndex ?? 0) === skin.paint)
    )
  );
}

function toBaseItem(
  item: CS2EconomyItem,
  { seed, stattrak, wear }: NonNullable<GameSkinChange["skin"]>
): CS2BaseInventoryItem {
  return {
    id: item.id,
    ...(item.hasSeed() && seed !== undefined ? { seed } : {}),
    ...(item.hasStatTrak() && stattrak !== undefined
      ? { statTrak: stattrak }
      : {}),
    ...(item.hasWear() && wear !== undefined
      ? {
          wear: Math.min(
            Math.max(Number(wear.toFixed(WEAR_DIGITS)), item.getMinimumWear()),
            item.getMaximumWear()
          )
        }
      : {})
  };
}

/** Nothing was added to it since it was made. */
function isPlain(item: CS2InventoryItem) {
  return (
    item.nameTag === undefined &&
    item.getStickersCount() === 0 &&
    item.getKeychainsCount() === 0
  );
}

function findSameItem(inventory: CS2Inventory, base: CS2BaseInventoryItem) {
  return inventory
    .getAll()
    .find(
      (item) =>
        item.id === base.id &&
        isPlain(item) &&
        item.souvenir !== true &&
        (item.statTrak !== undefined) === (base.statTrak !== undefined) &&
        (item.seed ?? 1) === (base.seed ?? 1) &&
        (base.wear === undefined ||
          Math.abs(item.getWear() - base.wear) < CS2_WEAR_FACTOR)
    );
}

function addItem(inventory: CS2Inventory, base: CS2BaseInventoryItem) {
  const uids = new Set(inventory.getAll().map(({ uid }) => uid));
  inventory.add(base);
  return ensure(inventory.getAll().find(({ uid }) => !uids.has(uid)));
}

function getGameItemUids({ loadouts }: UserLoadouts) {
  return new Set(
    loadouts.flatMap(({ loadout }) =>
      getLoadoutEntries(loadout).flatMap(({ item }) =>
        item.type === "inventory" && item.fromGame === true ? [item.uid] : []
      )
    )
  );
}

// Players who only ever picked skins in the game get a loadout to see them in.
function ensureLoadout(state: UserLoadouts, inventory: CS2Inventory) {
  if (state.loadouts.length > 0) {
    return state;
  }
  const loadout: UserLoadout = {
    id: crypto.randomUUID(),
    loadout: importEquipped(createDefaultLoadout(), inventory),
    name: GAME_LOADOUT_NAME
  };
  return { activeLoadoutId: loadout.id, loadouts: [loadout] };
}

function applyChange(
  state: UserLoadouts,
  inventory: CS2Inventory,
  change: GameSkinChange
): UserLoadouts {
  const { skin, team } = change;
  const active = getActiveLoadout(state);
  const item = findEconomyItem(change);
  assert(isUsableByTeam(item, team));
  const slot =
    active !== undefined
      ? findItemSlot(active.loadout, inventory, team, item)
      : undefined;

  function replaceLoadout(next: ReturnType<typeof place>): UserLoadouts {
    const { loadout } = ensure(next);
    return {
      ...state,
      loadouts: state.loadouts.map((current) =>
        current === active ? { ...current, loadout } : current
      )
    };
  }

  if (skin === null) {
    if (active !== undefined && slot !== undefined) {
      return replaceLoadout(
        (isGridSlot(slot) ? resetSlotFinish : resetSlot)(
          active.loadout,
          inventory,
          team,
          slot
        )
      );
    }
    for (const current of inventory.getAll()) {
      if (
        (team === CS2Team.CT ? current.equippedCT : current.equippedT) &&
        current.type === item.type &&
        (change.place !== "weapon" || current.definitionIndex === change.def)
      ) {
        inventory.unequip(current.uid, team);
      }
    }
    return state;
  }

  const base = toBaseItem(item, skin);
  const same = findSameItem(inventory, base);
  const target = same ?? addItem(inventory, base);
  if (
    same !== undefined &&
    base.statTrak !== undefined &&
    base.statTrak > (same.statTrak ?? 0)
  ) {
    inventory.edit(same.uid, { statTrak: base.statTrak });
  }
  if (active === undefined || slot === undefined) {
    inventory.equip(target.uid, team);
    return state;
  }
  const loadoutItem: LoadoutItem = {
    type: "inventory",
    uid: target.uid,
    // Theirs already, unless an earlier pick made it.
    ...(same === undefined || getGameItemUids(state).has(target.uid)
      ? { fromGame: true as const }
      : {})
  };
  const current = getLoadoutItem(active.loadout, team, slot);
  if (current?.type === "inventory" && current.uid === target.uid) {
    return state;
  }
  return replaceLoadout(
    place(active.loadout, inventory, team, slot, loadoutItem)
  );
}

/**
 * Puts the skins picked in the game in the loadout in use, and in the inventory
 * if they are not there yet. Items made by earlier picks go once nothing uses
 * them, so trying skins on does not fill the inventory.
 */
export function applyGameSkins(
  state: UserLoadouts,
  inventory: CS2Inventory,
  changes: GameSkinChange[]
): UserLoadouts {
  const initial = ensureLoadout(state, inventory);
  const gameItemUids = getGameItemUids(initial);
  const next = changes.reduce((current, change) => {
    const changed = applyChange(current, inventory, change);
    for (const uid of getGameItemUids(changed)) {
      gameItemUids.add(uid);
    }
    return changed;
  }, initial);
  for (const uid of gameItemUids) {
    const item = inventory.getAll().find((current) => current.uid === uid);
    if (
      item !== undefined &&
      isPlain(item) &&
      !item.statTrak &&
      item.equipped !== true &&
      item.equippedCT !== true &&
      item.equippedT !== true &&
      getLoadoutsUsingItem(next, uid).length === 0
    ) {
      inventory.remove(uid);
    }
  }
  return next;
}
