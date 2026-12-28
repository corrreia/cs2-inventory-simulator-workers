/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Inventory } from "@ianlucas/cs2-lib";
import { res } from "~/responses.server";
import { safeLoadInventory } from "~/shared/inventory";
import {
  existsUser,
  getUserInventory,
  getUserInventoryOptions
} from "./user.server";

export async function handleUserCachedResponse({
  generate,
  throwBody,
  userId
}: {
  args: string | null;
  generate:
    | ((inventory: CS2Inventory, userId: string) => unknown)
    | ((inventory: CS2Inventory, userId: string) => Promise<unknown>);
  throwBody: object | string;
  url: string;
  userId: string;
}) {
  const mimeType =
    typeof throwBody === "string" ? "text/html" : "application/json";
  if (!(await existsUser(userId))) {
    throw typeof throwBody === "string"
      ? res(throwBody, mimeType)
      : Response.json(throwBody);
  }
  const inventory = safeLoadInventory(
    await getUserInventory(userId),
    await getUserInventoryOptions(userId)
  );
  if (inventory === undefined) {
    throw typeof throwBody === "string"
      ? res(throwBody, mimeType)
      : Response.json(throwBody);
  }
  const generated = await generate(inventory, userId);
  const body =
    mimeType === "application/json"
      ? JSON.stringify(generated)
      : String(generated);
  return res(body, mimeType);
}
