/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { assert } from "@ianlucas/cs2-lib";
import { z } from "zod";
import { api, parseJsonBody } from "~/api.server";
import { middleware } from "~/middleware.server";
import {
  API_SCOPE,
  GAME_SERVER_SCOPE,
  STATTRAK_INCREMENT_SCOPE,
  getRequestApiKey,
  isApiKeyValid
} from "~/models/api-credential.server";
import { consumeStatTrakRateLimit } from "~/models/rate-limit.server";
import { apiPublicStatTrakIncrement } from "~/models/rule.server";
import { getActiveUserLoadout } from "~/models/user-loadout.server";
import { existsUser, manipulateUserInventory } from "~/models/user.server";
import {
  badRequest,
  conflict,
  methodNotAllowed,
  noContent,
  tooManyRequests,
  unauthorized
} from "~/responses.server";
import {
  getEquippedFlags,
  isEquippedForAny
} from "~/shared/inventory-equipped";
import { nonNegativeInt } from "~/shared/shapes";
import type { Route } from "./+types/api.increment-item-stattrak._index";

const MAX_AMOUNT = 1000;

export const action = api(async ({ request }: Route.ActionArgs) => {
  await middleware(request);
  if (request.method !== "POST") {
    throw methodNotAllowed;
  }
  const {
    amount,
    apiKey = getRequestApiKey(request),
    userId,
    targetUid
  } = z
    .object({
      amount: z.number().int().min(1).max(MAX_AMOUNT).default(1),
      apiKey: z.string().optional(),
      userId: z.string(),
      targetUid: nonNegativeInt
    })
    .parse(await parseJsonBody(request));

  if (apiKey !== undefined) {
    if (
      !(await isApiKeyValid(apiKey, [
        API_SCOPE,
        GAME_SERVER_SCOPE,
        STATTRAK_INCREMENT_SCOPE
      ]))
    ) {
      throw unauthorized;
    }
  } else {
    // Without a key, kills only count one at a time.
    if (amount > 1 || !(await apiPublicStatTrakIncrement.for(userId).get())) {
      throw unauthorized;
    }
    if (!(await consumeStatTrakRateLimit(`stattrak:${userId}:${targetUid}`))) {
      throw tooManyRequests;
    }
  }

  if (!(await existsUser(userId))) {
    throw badRequest;
  }

  try {
    await manipulateUserInventory({
      userId,
      async manipulate(inventory) {
        const equipped = getEquippedFlags(
          inventory,
          await getActiveUserLoadout(userId, inventory)
        );
        assert(isEquippedForAny(equipped.get(targetUid) ?? {}));
        for (let count = 0; count < amount; count++) {
          inventory.incrementItemStatTrak(targetUid);
        }
      }
    });
    return noContent;
  } catch (error) {
    // A conflict is worth another try, unlike the rest.
    return error === conflict ? conflict : badRequest;
  }
});

export { loader } from "./api.$";
