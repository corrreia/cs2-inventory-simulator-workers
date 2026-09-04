/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Economy, ensure } from "@ianlucas/cs2-lib";
import { z } from "zod";
import { api } from "~/api.server";
import { loadItemTranslation } from "~/item-translation.server";
import { middleware } from "~/middleware.server";
import {
  API_SCOPE,
  INVENTORY_SCOPE,
  isApiKeyValid
} from "~/models/api-credential.server";
import { manipulateUserInventory } from "~/models/user.server";
import { isValidLanguage } from "~/preferences/language.server";
import { badRequest, methodNotAllowed, unauthorized } from "~/responses.server";
import { random } from "~/utils/misc";
import type { Route } from "./+types/api.add-container._index";

export const action = api(async ({ request }: Route.ActionArgs) => {
  await middleware(request);
  if (request.method !== "POST") {
    throw methodNotAllowed;
  }
  const {
    apiKey,
    graffiti,
    language,
    name,
    souvenir,
    stickerCapsule,
    userId,
    weapon
  } = z
    .object({
      apiKey: z.string(),
      graffiti: z.boolean().optional(),
      language: z.string().optional(),
      name: z.string().optional(),
      souvenir: z.boolean().optional(),
      stickerCapsule: z.boolean().optional(),
      userId: z.string(),
      weapon: z.boolean().optional()
    })
    .parse(await request.json());

  if (!(await isApiKeyValid(apiKey, [API_SCOPE, INVENTORY_SCOPE]))) {
    throw unauthorized;
  }
  if (language !== undefined && !isValidLanguage(language)) {
    throw badRequest;
  }

  try {
    const item = ensure(
      random(
        CS2Economy.itemsAsArray.filter(
          (item) =>
            item.isContainer() &&
            (name === undefined ||
              item.name.toLowerCase().includes(name.toLowerCase())) &&
            (souvenir !== true || item.isSouvenirCase()) &&
            (stickerCapsule !== true || item.isStickerCapsule()) &&
            (weapon !== true || item.isWeaponCase()) &&
            (graffiti !== true || item.isGraffitiBox())
        )
      )
    );
    const translated =
      language === undefined
        ? item.language
        : (await loadItemTranslation(request, language))[item.id];
    await manipulateUserInventory({
      userId,
      manipulate(inventory) {
        inventory.add({
          id: item.id
        });
      }
    });
    return Response.json({ ...item.item, ...translated });
  } catch {
    return badRequest;
  }
});

export { loader } from "./api.$";
