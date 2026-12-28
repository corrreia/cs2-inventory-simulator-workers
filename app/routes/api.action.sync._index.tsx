/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Team } from "@ianlucas/cs2-lib";
import { z } from "zod";
import { api, parseJsonBody } from "~/api.server";
import { requireUser } from "~/auth.server";
import { SyncAction } from "~/data/sync";
import { middleware } from "~/middleware.server";
import {
  enforceCraftRulesForInventoryItem,
  enforceEditRulesForInventoryItem
} from "~/models/item-attribute-rules.server";
import { enforceCraftItemHideRules } from "~/models/item-hide-rules.server";
import {
  inventoryItemAllowEdit,
  inventoryMaxLoadouts
} from "~/models/rule.server";
import { manipulateUserInventory } from "~/models/user.server";
import { methodNotAllowed } from "~/responses.server";
import { addInventoryItem, editInventoryItem } from "~/shared/inventory";
import { LOADOUT_SLOTS } from "~/shared/loadout";
import {
  clientInventoryItemShape,
  itemEditorAttributesShape,
  nonNegativeInt,
  syncInventoryShape,
  teamShape
} from "~/shared/shapes";
import { LOADOUT_NAME_MAX_LENGTH } from "~/shared/user-loadouts";
import type { Route } from "./+types/api.action.sync._index";

const loadoutShape = {
  id: z.uuid()
};

const loadoutNameShape = z.string().trim().min(1).max(LOADOUT_NAME_MAX_LENGTH);

const loadoutSlotShape = {
  ...loadoutShape,
  slot: z.enum(LOADOUT_SLOTS),
  team: z.literal(CS2Team.CT).or(z.literal(CS2Team.T))
};

const loadoutItemShape = z.discriminatedUnion("type", [
  z.object({ type: z.literal("inventory"), uid: nonNegativeInt }),
  z.object({
    type: z.literal("snapshot"),
    item: z.object({ id: nonNegativeInt })
  })
]);

const actionShape = z.discriminatedUnion("type", [
  z.object({
    type: z.literal(SyncAction.Add),
    item: clientInventoryItemShape
  }),
  z.object({
    type: z.literal(SyncAction.AddFromCache),
    data: syncInventoryShape
  }),
  z.object({
    type: z.literal(SyncAction.Equip),
    uid: nonNegativeInt,
    team: teamShape.optional()
  }),
  z.object({
    type: z.literal(SyncAction.Unequip),
    uid: nonNegativeInt,
    team: teamShape.optional()
  }),
  z.object({
    type: z.literal(SyncAction.Remove),
    uid: nonNegativeInt
  }),
  z.object({
    type: z.literal(SyncAction.Edit),
    uid: nonNegativeInt,
    attributes: itemEditorAttributesShape
  }),
  z.object({
    type: z.literal(SyncAction.RemoveAllItems)
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutCreate),
    ...loadoutShape,
    name: loadoutNameShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutRename),
    ...loadoutShape,
    name: loadoutNameShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutDelete),
    ...loadoutShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutImportEquipped),
    ...loadoutShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutUse),
    id: loadoutShape.id.nullable()
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutPlace),
    ...loadoutSlotShape,
    item: loadoutItemShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutResetSlot),
    ...loadoutSlotShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutResetSlotFinish),
    ...loadoutSlotShape
  }),
  z.object({
    type: z.literal(SyncAction.LoadoutRemoveSlot),
    ...loadoutShape,
    slot: loadoutSlotShape.slot
  })
]);

export type ActionShape = z.infer<typeof actionShape>;

export type ApiActionSyncData = {
  syncedAt: number;
};

export const action = api(async ({ request }: Route.ActionArgs) => {
  await middleware(request);
  if (request.method !== "POST") {
    throw methodNotAllowed;
  }
  const { id: userId, inventory: rawInventory } = await requireUser(request);
  const { syncedAt, actions } = z
    .object({
      syncedAt: z.number(),
      actions: z.array(actionShape)
    })
    .parse(await parseJsonBody(request));
  let addedFromCache = false;
  let maxLoadouts: number | undefined;
  const { syncedAt: responseSyncedAt } = await manipulateUserInventory({
    syncedAt,
    userId,
    async manipulate(inventory, loadouts) {
      for (const action of actions) {
        switch (action.type) {
          case SyncAction.Add:
            await enforceCraftItemHideRules(action.item.id, userId);
            await enforceCraftRulesForInventoryItem(action.item, userId);
            addInventoryItem(inventory, action.item);
            break;
          case SyncAction.AddFromCache:
            if (rawInventory === null && !addedFromCache) {
              for (const item of Object.values(action.data.items)) {
                try {
                  await enforceCraftItemHideRules(item.id, userId);
                  await enforceCraftRulesForInventoryItem(item, userId);
                  addInventoryItem(inventory, item);
                } catch {}
              }
              addedFromCache = true;
            }
            break;
          case SyncAction.Equip:
            inventory.equip(action.uid, action.team);
            break;
          case SyncAction.Unequip:
            inventory.unequip(action.uid, action.team);
            break;
          case SyncAction.Remove:
            inventory.remove(action.uid);
            break;
          case SyncAction.Edit:
            await inventoryItemAllowEdit.for(userId).truthy();
            await enforceEditRulesForInventoryItem(
              action.attributes,
              userId,
              inventory.get(action.uid)
            );
            editInventoryItem(inventory, action.uid, action.attributes);
            break;
          case SyncAction.RemoveAllItems:
            inventory.removeAll();
            break;
          case SyncAction.LoadoutCreate:
          case SyncAction.LoadoutDelete:
          case SyncAction.LoadoutImportEquipped:
          case SyncAction.LoadoutPlace:
          case SyncAction.LoadoutRemoveSlot:
          case SyncAction.LoadoutRename:
          case SyncAction.LoadoutResetSlot:
          case SyncAction.LoadoutResetSlotFinish:
          case SyncAction.LoadoutUse:
            maxLoadouts ??= await inventoryMaxLoadouts.for(userId).get();
            await loadouts.apply(action, maxLoadouts);
            break;
        }
        await loadouts.detachRemovedItems();
      }
    }
  });

  return Response.json({
    syncedAt: responseSyncedAt.getTime()
  } satisfies ApiActionSyncData);
});

export { loader } from "./api.$";
