/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { api } from "~/api.server";
import { middleware } from "~/middleware.server";
import { getUserEquippedResponse } from "~/models/user-equipped.server";
import type { Route } from "./+types/api.equipped.v5.$userId[.]json._index";

export const loader = api(
  async ({ params: { userId }, request }: Route.LoaderArgs) => {
    await middleware(request, userId);
    return await getUserEquippedResponse(userId);
  }
);
