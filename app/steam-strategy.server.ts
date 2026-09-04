/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SteamStrategy as BaseSteamStrategy } from "@ianlucas/remix-auth-steam";
import { steamApiKey, steamCallbackUrl } from "./models/rule.server";
import { upsertUser } from "./models/user.server";
import { getSteamUserSummary } from "./steam-api.server";

export class SteamStrategy extends BaseSteamStrategy<string> {
  constructor() {
    super(
      async () => ({ returnURL: await steamCallbackUrl.get() }),
      async ({ userID }) =>
        await upsertUser(
          await getSteamUserSummary(userID, await steamApiKey.get())
        )
    );
  }
}
