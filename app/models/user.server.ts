/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CS2Inventory, CS2InventorySpec } from "@ianlucas/cs2-lib";
import { env } from "cloudflare:workers";
import { and, eq, lt } from "drizzle-orm";
import { db } from "~/db.server";
import { users } from "~/db/schema.server";
import { getRequestContext } from "~/request-context.server";
import { badRequest, conflict } from "~/responses.server";
import { isInactive } from "~/shared/inactivity";
import {
  createInventory,
  hasInventoryContent,
  loadOrCreateInventory,
  safeLoadInventory
} from "~/shared/inventory";
import { hasInventoryLoadChanges } from "./inventory-recovery.server";
import {
  inventoryInactivityResetDays,
  inventoryMaxItems,
  inventoryStorageUnitMaxItems
} from "./rule.server";
import {
  UserLoadoutsDraft,
  createUserLoadoutsDraft
} from "./user-loadout.server";

// Until they sign in, which brings their own.
const DEFAULT_STEAM_AVATAR =
  "https://avatars.steamstatic.com/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb_medium.jpg";

export async function getUserInventoryOptions(userId: string) {
  return {
    maxItems: await inventoryMaxItems.for(userId).get(),
    storageUnitMaxItems: await inventoryStorageUnitMaxItems.for(userId).get()
  };
}

export async function loadOrCreateUserInventory(
  userId: string,
  rawInventory: string | null,
  options?: Partial<CS2InventorySpec>
) {
  return loadOrCreateInventory(
    rawInventory,
    options ?? (await getUserInventoryOptions(userId))
  );
}

async function getInventoryRecord(userId: string) {
  const [user] = await db
    .select({
      inventoryRevision: users.inventoryRevision,
      rawInventory: users.rawInventory,
      syncedAt: users.syncedAt
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user;
}

export async function getUserInventory(userId: string) {
  await ensureActiveInventory(userId);
  return (await getInventoryRecord(userId))?.rawInventory ?? null;
}

export async function upsertUser(user: {
  avatar: { medium: string };
  nickname: string;
  steamID: string;
}) {
  const now = new Date();
  const [result] = await db
    .insert(users)
    .values({
      avatar: user.avatar.medium,
      id: user.steamID,
      name: user.nickname,
      updatedAt: now
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        avatar: user.avatar.medium,
        name: user.nickname,
        updatedAt: now
      }
    })
    .returning({ id: users.id });
  return result.id;
}

/** Someone who plays on a game server but may never have signed in here. */
export async function ensureGameUser(userId: string, name: string) {
  await db
    .insert(users)
    .values({ avatar: DEFAULT_STEAM_AVATAR, id: userId, name })
    .onConflictDoNothing();
}

export async function findUniqueUser(userId: string) {
  await ensureActiveInventory(userId);
  const [user] = await db
    .select({
      avatar: users.avatar,
      createdAt: users.createdAt,
      id: users.id,
      inventory: users.rawInventory,
      name: users.name,
      syncedAt: users.syncedAt,
      updatedAt: users.updatedAt
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (user === undefined) {
    throw new Error("User not found.");
  }
  return user;
}

export async function existsUser(userId: string) {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user !== undefined;
}

async function compareAndSetInventory({
  expectedRevision,
  loadouts,
  rawInventory,
  recovery,
  userId
}: {
  expectedRevision: number;
  loadouts?: UserLoadoutsDraft;
  rawInventory: string;
  recovery?: { changes?: string; rawInventory: string; reason: string };
  userId: string;
}) {
  const syncedAt = new Date();
  const statements = loadouts?.getSaveStatements(expectedRevision) ?? [];

  if (recovery !== undefined) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO "UserInventoryRecovery"
          ("changes", "createdAt", "id", "rawInventory", "reason", "userId")
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM "User"
           WHERE "id" = ? AND "inventoryRevision" = ?
         )`
      ).bind(
        recovery.changes ?? null,
        syncedAt.getTime(),
        crypto.randomUUID(),
        recovery.rawInventory,
        recovery.reason,
        userId,
        userId,
        expectedRevision
      )
    );
  }

  statements.push(
    env.DB.prepare(
      `UPDATE "User"
       SET "rawInventory" = ?,
           "inventoryRevision" = "inventoryRevision" + 1,
           "syncedAt" = ?,
           "updatedAt" = ?
       WHERE "id" = ? AND "inventoryRevision" = ?`
    ).bind(
      rawInventory,
      syncedAt.getTime(),
      syncedAt.getTime(),
      userId,
      expectedRevision
    )
  );

  const results = await env.DB.batch(statements);
  const update = results.at(-1);
  if (update?.meta.changes !== 1) {
    throw conflict;
  }
  return { syncedAt };
}

export async function updateUserInventory(
  userId: string,
  rawInventory: string
) {
  const user = await getInventoryRecord(userId);
  if (user === undefined) {
    throw new Error("User not found.");
  }
  return await compareAndSetInventory({
    expectedRevision: user.inventoryRevision,
    rawInventory,
    userId
  });
}

export async function ensureActiveInventory(userId: string) {
  const context = getRequestContext();
  if (context?.checkedInventories.has(userId)) {
    return;
  }

  const [user] = await db
    .select({
      inventoryRevision: users.inventoryRevision,
      lastSeenAt: users.lastSeenAt,
      rawInventory: users.rawInventory
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (user === undefined) {
    context?.checkedInventories.add(userId);
    return;
  }

  const inactivityDays = await inventoryInactivityResetDays.for(userId).get();
  if (
    inactivityDays > 0 &&
    isInactive(user.lastSeenAt, inactivityDays) &&
    hasInventoryContent(user.rawInventory) &&
    (safeLoadInventory(user.rawInventory)?.size() ?? 0) > 0
  ) {
    try {
      await compareAndSetInventory({
        expectedRevision: user.inventoryRevision,
        rawInventory: new CS2Inventory().stringify(),
        userId
      });
    } catch (error) {
      if (error !== conflict) {
        throw error;
      }
    }
  }
  context?.checkedInventories.add(userId);
}

export async function touchLastSeen(userId: string, throttleMs = 3_600_000) {
  await ensureActiveInventory(userId);
  const now = Date.now();
  await db
    .update(users)
    .set({ lastSeenAt: new Date(now), updatedAt: new Date(now) })
    .where(
      and(
        eq(users.id, userId),
        lt(users.lastSeenAt, new Date(now - throttleMs))
      )
    );
}

export async function getUserSyncedAt(userId: string) {
  const user = await getInventoryRecord(userId);
  if (user === undefined) {
    throw new Error("User not found.");
  }
  return user.syncedAt;
}

export async function manipulateUserInventory({
  manipulate,
  syncedAt,
  userId
}: {
  manipulate:
    | ((inventory: CS2Inventory, loadouts: UserLoadoutsDraft) => void)
    | ((inventory: CS2Inventory, loadouts: UserLoadoutsDraft) => Promise<void>);
  syncedAt?: number;
  userId: string;
}) {
  await ensureActiveInventory(userId);
  const options = await getUserInventoryOptions(userId);
  const user = await getInventoryRecord(userId);
  if (user === undefined) {
    throw new Error("User not found.");
  }

  const loadedInventory = safeLoadInventory(user.rawInventory, options);
  const wipedInventory =
    loadedInventory === undefined && hasInventoryContent(user.rawInventory)
      ? user.rawInventory
      : undefined;
  const inventory = loadedInventory ?? createInventory(options);
  const loadouts = createUserLoadoutsDraft(userId, inventory);
  try {
    await manipulate(inventory, loadouts);
  } catch {
    throw badRequest;
  }
  if (syncedAt !== undefined && syncedAt !== user.syncedAt.getTime()) {
    throw conflict;
  }
  await loadouts.detachRemovedItems(
    wipedInventory !== undefined ||
      hasInventoryLoadChanges(inventory.loadChanges)
  );

  const recovery =
    wipedInventory !== undefined
      ? { rawInventory: wipedInventory, reason: "wipe" }
      : user.rawInventory !== null &&
          hasInventoryLoadChanges(inventory.loadChanges)
        ? {
            changes: JSON.stringify(inventory.loadChanges),
            rawInventory: user.rawInventory,
            reason: "load-change"
          }
        : undefined;

  return await compareAndSetInventory({
    expectedRevision: user.inventoryRevision,
    loadouts,
    rawInventory: inventory.stringify(),
    recovery,
    userId
  });
}

export async function getUserBasicData(userId: string) {
  const [user] = await db
    .select({ avatar: users.avatar, id: users.id, name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user;
}

export async function resetUserInventory(userId: string) {
  return await manipulateUserInventory({
    manipulate: (inventory) => void inventory.removeAll(),
    userId
  });
}
