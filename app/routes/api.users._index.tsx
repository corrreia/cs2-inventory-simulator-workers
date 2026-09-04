/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { count, desc, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { api } from "~/api.server";
import { db } from "~/db.server";
import { users } from "~/db/schema.server";
import { middleware } from "~/middleware.server";
import { isValidApiRequest } from "~/middlewares/is-valid-api-request.server";
import { API_SCOPE } from "~/models/api-credential.server";
import type { Route } from "./+types/api.users._index";

export const loader = api(async ({ request }: Route.LoaderArgs) => {
  await middleware(request);
  await isValidApiRequest(request, [API_SCOPE]);
  const url = new URL(request.url);
  const page = z.coerce
    .number()
    .int()
    .nonnegative()
    .parse(url.searchParams.get("page") ?? "0");
  const search = z
    .string()
    .parse(url.searchParams.get("search") ?? "")
    .trim();
  const take = 10;
  const filter =
    search.length === 0
      ? undefined
      : or(like(users.name, `%${search}%`), like(users.id, `%${search}%`));

  const [{ value: total }] = await db
    .select({ value: count() })
    .from(users)
    .where(filter);
  const rows = await db
    .select({
      avatar: users.avatar,
      id: users.id,
      name: users.name,
      updatedAt: users.updatedAt,
      groupId: sql<string | null>`(
        SELECT ug."groupId"
        FROM "UserGroup" ug
        INNER JOIN "Group" g ON g."id" = ug."groupId"
        WHERE ug."userId" = ${users.id}
        ORDER BY g."priority" DESC
        LIMIT 1
      )`
    })
    .from(users)
    .where(filter)
    .orderBy(desc(users.syncedAt))
    .limit(take)
    .offset(page * take);

  return Response.json({
    results: rows.map(({ groupId, ...user }) => ({
      ...user,
      groups: groupId === null ? [] : [{ groupId }]
    })),
    controls: {
      count: total,
      size: Math.ceil(total / take)
    }
  });
});
