/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { eq } from "drizzle-orm";
import { api } from "~/api.server";
import { db } from "~/db.server";
import { userGroups, users } from "~/db/schema.server";
import { middleware } from "~/middleware.server";
import { isValidApiRequest } from "~/middlewares/is-valid-api-request.server";
import { API_SCOPE } from "~/models/api-credential.server";
import { ensureActiveInventory } from "~/models/user.server";
import type { Route } from "./+types/api.user.$userId._index";

export const loader = api(
  async ({ request, params: { userId } }: Route.LoaderArgs) => {
    await middleware(request);
    await isValidApiRequest(request, [API_SCOPE]);
    await ensureActiveInventory(userId);
    const [user] = await db
      .select({
        avatar: users.avatar,
        createdAt: users.createdAt,
        id: users.id,
        lastSeenAt: users.lastSeenAt,
        name: users.name,
        rawInventory: users.rawInventory,
        syncedAt: users.syncedAt,
        updatedAt: users.updatedAt
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (user === undefined) {
      return Response.json(null);
    }
    const memberships = await db
      .select()
      .from(userGroups)
      .where(eq(userGroups.userId, userId));
    return Response.json({ ...user, groups: memberships });
  }
);
