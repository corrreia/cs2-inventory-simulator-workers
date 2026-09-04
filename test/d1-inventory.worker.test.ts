import { CS2Economy, CS2Inventory, CS2_ITEMS } from "@ianlucas/cs2-lib";
import { english } from "@ianlucas/cs2-lib/translations/english";
import { env } from "cloudflare:test";
import { expect, test } from "vitest";
import { runWithRequestContext } from "../app/request-context.server";
import {
  ensureActiveInventory,
  manipulateUserInventory
} from "../app/models/user.server";

CS2Economy.load({ items: CS2_ITEMS, language: english });

async function insertUser(
  id: string,
  rawInventory = new CS2Inventory().stringify(),
  lastSeenAt = Date.now()
) {
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO "User"
      ("id", "avatar", "createdAt", "inventoryRevision", "lastSeenAt", "name", "rawInventory", "syncedAt", "updatedAt")
     VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`
  )
    .bind(
      id,
      "https://example.com/avatar.png",
      now,
      lastSeenAt,
      "Test User",
      rawInventory,
      now,
      now
    )
    .run();
}

test("D1 schema contains only the application source-of-truth tables", async () => {
  const result = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
  ).all<{ name: string }>();
  const names = result.results.map(({ name }) => name);
  expect(names).toContain("User");
  expect(names).toContain("UserInventoryRecovery");
  expect(names).not.toContain("UserInventoryItem");
  expect(names).not.toContain("EconomyPrice");
  expect(names).not.toContain("RateLimitBucket");
});

test("concurrent inventory mutations cannot silently overwrite each other", async () => {
  const userId = "76561198000000001";
  await insertUser(userId);

  let ready = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const mutate = () =>
    manipulateUserInventory({
      userId,
      async manipulate() {
        ready += 1;
        if (ready === 2) release();
        await gate;
      }
    });

  const results = await Promise.allSettled([mutate(), mutate()]);
  expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(
    1
  );
  const rejected = results.find(({ status }) => status === "rejected");
  expect(rejected?.status).toBe("rejected");
  if (rejected?.status === "rejected") {
    expect(rejected.reason).toBeInstanceOf(Response);
    expect((rejected.reason as Response).status).toBe(409);
  }

  const user = await env.DB.prepare(
    'SELECT "inventoryRevision" FROM "User" WHERE "id" = ?'
  )
    .bind(userId)
    .first<{ inventoryRevision: number }>();
  expect(user?.inventoryRevision).toBe(1);
});

test("inventory repair and recovery records commit together", async () => {
  const userId = "76561198000000002";
  await insertUser(userId, '{"items":');

  await manipulateUserInventory({ userId, manipulate() {} });

  const recovery = await env.DB.prepare(
    'SELECT "rawInventory", "reason" FROM "UserInventoryRecovery" WHERE "userId" = ?'
  )
    .bind(userId)
    .first<{ rawInventory: string; reason: string }>();
  const user = await env.DB.prepare(
    'SELECT "inventoryRevision", "rawInventory" FROM "User" WHERE "id" = ?'
  )
    .bind(userId)
    .first<{ inventoryRevision: number; rawInventory: string }>();

  expect(recovery).toEqual({ rawInventory: '{"items":', reason: "wipe" });
  expect(user?.inventoryRevision).toBe(1);
  expect(user?.rawInventory).toBe(new CS2Inventory().stringify());
});

test("an expired inventory is cleared lazily before an authoritative read", async () => {
  const userId = "76561198000000003";
  const inventory = new CS2Inventory();
  inventory.add({ id: 360 });
  await insertUser(userId, inventory.stringify(), Date.now() - 2 * 86_400_000);
  await env.DB.prepare(
    'INSERT INTO "Rule" ("name", "type", "value") VALUES (?, ?, ?)'
  )
    .bind("inventoryInactivityResetDays", "number", "1")
    .run();

  await runWithRequestContext(() => ensureActiveInventory(userId));

  const user = await env.DB.prepare(
    'SELECT "inventoryRevision", "rawInventory" FROM "User" WHERE "id" = ?'
  )
    .bind(userId)
    .first<{ inventoryRevision: number; rawInventory: string }>();
  expect(user?.inventoryRevision).toBe(1);
  expect(user?.rawInventory).toBe(new CS2Inventory().stringify());
});
