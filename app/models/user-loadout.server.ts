/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Inventory, assert } from "@ianlucas/cs2-lib";
import { env } from "cloudflare:workers";
import { asc, eq } from "drizzle-orm";
import { db } from "~/db.server";
import { userLoadouts, users } from "~/db/schema.server";
import { Loadout, detachItems, getInventoryItemIds } from "~/shared/loadout";
import {
  LoadoutAction,
  UserLoadouts,
  applyLoadoutAction,
  detachMissingItems,
  detachRemovedItems
} from "~/shared/user-loadouts";

const LOADOUT_DATA_VERSION = 1;

function parseLoadout(data: string): Loadout {
  const { version, ...loadout } = JSON.parse(data);
  assert(version === LOADOUT_DATA_VERSION);
  return loadout;
}

function stringifyLoadout(loadout: Loadout) {
  return JSON.stringify({ version: LOADOUT_DATA_VERSION, ...loadout });
}

export async function getUserLoadouts(userId: string): Promise<UserLoadouts> {
  const [[user], loadouts] = await db.batch([
    db
      .select({ activeLoadoutId: users.activeLoadoutId })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
    db
      .select({
        data: userLoadouts.data,
        id: userLoadouts.id,
        name: userLoadouts.name
      })
      .from(userLoadouts)
      .where(eq(userLoadouts.userId, userId))
      .orderBy(asc(userLoadouts.createdAt), asc(userLoadouts.id))
  ]);
  assert(user);
  return {
    activeLoadoutId: user.activeLoadoutId,
    loadouts: loadouts.map(({ data, id, name }) => ({
      id,
      loadout: parseLoadout(data),
      name
    }))
  };
}

export async function getActiveUserLoadout(
  userId: string,
  inventory: CS2Inventory
) {
  const [active] = await db
    .select({ data: userLoadouts.data })
    .from(users)
    .innerJoin(userLoadouts, eq(userLoadouts.id, users.activeLoadoutId))
    .where(eq(users.id, userId))
    .limit(1);
  return active !== undefined
    ? detachItems(
        parseLoadout(active.data),
        getInventoryItemIds(inventory),
        new Map()
      )
    : undefined;
}

// Every statement only applies while the user is still at `revision`, so they
// must run in the same batch as, and before, the update that increments it.
function getSaveStatements(
  userId: string,
  revision: number,
  previous: UserLoadouts,
  next: UserLoadouts
) {
  const isCurrent = `EXISTS (
    SELECT 1 FROM "User" WHERE "id" = ? AND "inventoryRevision" = ?
  )`;
  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  const previousById = new Map(
    previous.loadouts.map((loadout) => [loadout.id, loadout])
  );
  const nextIds = new Set(next.loadouts.map(({ id }) => id));
  for (const id of previousById.keys()) {
    if (!nextIds.has(id)) {
      statements.push(
        env.DB.prepare(
          `DELETE FROM "UserLoadout"
           WHERE "id" = ? AND "userId" = ? AND ${isCurrent}`
        ).bind(id, userId, userId, revision)
      );
    }
  }
  next.loadouts.forEach((current, index) => {
    const data = stringifyLoadout(current.loadout);
    const previousLoadout = previousById.get(current.id);
    if (previousLoadout === undefined) {
      statements.push(
        env.DB.prepare(
          `INSERT INTO "UserLoadout"
            ("createdAt", "data", "id", "name", "updatedAt", "userId")
           SELECT ?, ?, ?, ?, ?, ? WHERE ${isCurrent}`
        ).bind(
          // Loadouts created together keep their order.
          now + index,
          data,
          current.id,
          current.name,
          now,
          userId,
          userId,
          revision
        )
      );
    } else if (previousLoadout !== current) {
      statements.push(
        env.DB.prepare(
          `UPDATE "UserLoadout" SET "data" = ?, "name" = ?, "updatedAt" = ?
           WHERE "id" = ? AND "userId" = ? AND ${isCurrent}`
        ).bind(data, current.name, now, current.id, userId, userId, revision)
      );
    }
  });
  if (next.activeLoadoutId !== previous.activeLoadoutId) {
    statements.push(
      env.DB.prepare(
        `UPDATE "User" SET "activeLoadoutId" = ?
         WHERE "id" = ? AND "inventoryRevision" = ?`
      ).bind(next.activeLoadoutId, userId, revision)
    );
  }
  return statements;
}

// Loadouts are only read from the database when an action or a removed item
// touches them.
export function createUserLoadoutsDraft(
  userId: string,
  inventory: CS2Inventory
) {
  let itemIds = getInventoryItemIds(inventory);
  let initial: UserLoadouts | undefined;
  let state: UserLoadouts | undefined;

  async function load() {
    if (state === undefined) {
      state = initial = await getUserLoadouts(userId);
    }
    return state;
  }

  return {
    async apply(action: LoadoutAction, maxLoadouts: number) {
      state = applyLoadoutAction(await load(), action, {
        inventory,
        maxLoadouts
      });
    },

    async update(change: (state: UserLoadouts) => UserLoadouts) {
      // The inventory may have been cleared since they were saved.
      state = change(detachMissingItems(await load(), inventory));
    },

    async detachRemovedItems(force = false) {
      const previousItemIds = itemIds;
      itemIds = getInventoryItemIds(inventory);
      const isRemoved = [...previousItemIds].some(
        ([uid, id]) => itemIds.get(uid) !== id
      );
      if (force || isRemoved) {
        state = detachRemovedItems(await load(), itemIds, previousItemIds);
      }
    },

    getSaveStatements(revision: number) {
      return initial !== undefined && state !== undefined && state !== initial
        ? getSaveStatements(userId, revision, initial, state)
        : [];
    }
  };
}

export type UserLoadoutsDraft = ReturnType<typeof createUserLoadoutsDraft>;
