/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { generate } from "~/shared/inventory-equipped-v5";
import {
  Rule,
  inventoryItemEquipHideModel,
  inventoryItemEquipHideType
} from "./rule.server";
import { handleUserCachedResponse } from "./user-cache.server";
import { getActiveUserLoadout } from "./user-loadout.server";

export const ApiEquippedV5UserIdJsonUrl = "/api/equipped/v5/$userId.json";

/** What the game server puts on a player. */
export async function getUserEquippedResponse(userId: string) {
  const rules = await Rule.getMany(
    {
      inventoryItemEquipHideModel,
      inventoryItemEquipHideType
    },
    userId
  );
  const args = [
    rules.inventoryItemEquipHideModel,
    rules.inventoryItemEquipHideType
  ].join(";");
  return await handleUserCachedResponse({
    args,
    async generate(inventory) {
      return generate(
        inventory,
        {
          models: rules.inventoryItemEquipHideModel,
          types: rules.inventoryItemEquipHideType
        },
        await getActiveUserLoadout(userId, inventory)
      );
    },
    throwBody: {},
    url: ApiEquippedV5UserIdJsonUrl,
    userId
  });
}
