/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Team } from "@ianlucas/cs2-lib";
import { z } from "zod";
import { api, parseJsonBody } from "~/api.server";
import {
  API_SCOPE,
  GAME_SERVER_SCOPE,
  getRequestApiKey,
  isApiKeyValid
} from "~/models/api-credential.server";
import { getUserEquippedResponse } from "~/models/user-equipped.server";
import {
  ensureGameUser,
  manipulateUserInventory,
  touchLastSeen
} from "~/models/user.server";
import { conflict, methodNotAllowed, unauthorized } from "~/responses.server";
import { applyGameSkins } from "~/shared/game-skins";
import { nonNegativeInt } from "~/shared/shapes";
import type { Route } from "./+types/api.game-skins._index";

const MAX_CHANGES = 100;
const MAX_ATTEMPTS = 3;

const bodyShape = z.object({
  changes: z
    .array(
      z.object({
        def: nonNegativeInt,
        place: z.enum(["gloves", "knife", "weapon"]),
        skin: z
          .object({
            paint: nonNegativeInt,
            seed: nonNegativeInt.optional(),
            stattrak: nonNegativeInt.optional(),
            wear: z.number().min(0).max(1).optional()
          })
          .nullable(),
        team: z.union([z.literal(CS2Team.T), z.literal(CS2Team.CT)])
      })
    )
    .min(1)
    .max(MAX_CHANGES),
  name: z.string().trim().max(128),
  // Steam accounts of people.
  userId: z.string().regex(/^7656119\d{10}$/)
});

export const action = api(async ({ request }: Route.ActionArgs) => {
  if (request.method !== "POST") {
    throw methodNotAllowed;
  }
  const apiKey = getRequestApiKey(request);
  if (
    apiKey === undefined ||
    !(await isApiKeyValid(apiKey, [API_SCOPE, GAME_SERVER_SCOPE]))
  ) {
    throw unauthorized;
  }
  const { changes, name, userId } = bodyShape.parse(
    await parseJsonBody(request)
  );
  await ensureGameUser(userId, name || userId);
  await touchLastSeen(userId);

  // The player may be changing things on the site at the same moment.
  for (let attempt = 1; ; attempt++) {
    try {
      await manipulateUserInventory({
        userId,
        manipulate: (inventory, loadouts) =>
          loadouts.update((state) => applyGameSkins(state, inventory, changes))
      });
      break;
    } catch (error) {
      if (error !== conflict || attempt === MAX_ATTEMPTS) {
        throw error;
      }
    }
  }
  return await getUserEquippedResponse(userId);
});

export { loader } from "./api.$";
