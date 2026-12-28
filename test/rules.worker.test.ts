import { CS2_MAX_STICKERS } from "@ianlucas/cs2-lib";
import { env } from "cloudflare:test";
import { beforeEach, expect, test } from "vitest";
import {
  Rule,
  appName,
  craftAllowNametag,
  craftHideId,
  craftHideType,
  inventoryItemMaxStickers,
  inventoryMaxItems,
  inventoryMaxLoadouts
} from "../app/models/rule.server";

const userId = "76561197960287930";

type Values = Record<string, string>;

function insertGroup(id: string, priority: number, values: Values) {
  return [
    env.DB.prepare('INSERT INTO "Group" ("id", "priority") VALUES (?, ?)').bind(
      id,
      priority
    ),
    env.DB.prepare(
      'INSERT INTO "UserGroup" ("groupId", "userId") VALUES (?, ?)'
    ).bind(id, userId),
    ...Object.entries(values).map(([name, value]) =>
      env.DB.prepare(
        'INSERT INTO "GroupRule" ("groupId", "name", "value") VALUES (?, ?, ?)'
      ).bind(id, name, value)
    )
  ];
}

async function insertRules(rules: Values, user: Values = {}) {
  await env.DB.batch([
    ...Object.entries(rules).map(([name, value]) =>
      env.DB.prepare('INSERT INTO "Rule" ("name", "value") VALUES (?, ?)').bind(
        name,
        value
      )
    ),
    ...Object.entries(user).map(([name, value]) =>
      env.DB.prepare(
        'INSERT INTO "UserRule" ("name", "userId", "value") VALUES (?, ?, ?)'
      ).bind(name, userId, value)
    )
  ]);
}

beforeEach(async () => {
  await env.DB.batch(
    ["GroupRule", "UserRule", "UserGroup", "Group", "Rule", "User"].map(
      (table) => env.DB.prepare(`DELETE FROM "${table}"`)
    )
  );
  await env.DB.prepare(
    'INSERT INTO "User" ("id", "avatar", "name") VALUES (?, ?, ?)'
  )
    .bind(userId, "avatar", "User")
    .run();
});

test("a rule comes from the user, then their groups, then itself, then its default", async () => {
  await insertRules(
    {
      appName: "Global",
      inventoryMaxItems: "100",
      inventoryMaxLoadouts: "20"
    },
    { inventoryMaxItems: "300" }
  );
  await env.DB.batch(
    insertGroup("vip", 1, {
      inventoryMaxItems: "200",
      inventoryMaxLoadouts: "30"
    })
  );
  const rules = {
    appName,
    craftAllowNametag,
    inventoryMaxItems,
    inventoryMaxLoadouts
  };
  expect(await Rule.getMany(rules, userId)).toEqual({
    appName: "Global",
    craftAllowNametag: craftAllowNametag.defaultValue,
    inventoryMaxItems: 300,
    inventoryMaxLoadouts: 30
  });
  expect(await Rule.getMany(rules)).toMatchObject({
    inventoryMaxItems: 100,
    inventoryMaxLoadouts: 20
  });
  expect(await inventoryMaxItems.for(userId).get()).toBe(300);
  expect(await inventoryMaxItems.get()).toBe(100);
});

test("the group with the highest priority wins, then the first by id", async () => {
  await insertRules({
    appName: "Global",
    inventoryMaxItems: "100",
    inventoryMaxLoadouts: "20"
  });
  await env.DB.batch([
    ...insertGroup("b", 1, {
      appName: "b",
      inventoryMaxItems: "200",
      inventoryMaxLoadouts: "30"
    }),
    ...insertGroup("a", 1, { appName: "a" }),
    ...insertGroup("c", 2, { inventoryMaxItems: "250" })
  ]);
  expect(
    await Rule.getMany(
      { appName, inventoryMaxItems, inventoryMaxLoadouts },
      userId
    )
  ).toEqual({ appName: "a", inventoryMaxItems: 250, inventoryMaxLoadouts: 30 });
});

test("stored values are parsed by type and transformed", async () => {
  await insertRules({
    craftAllowNametag: "false",
    craftHideId: "1;2;3",
    craftHideType: "weapon; ; agent"
  });
  expect(
    await Rule.getMany({
      craftAllowNametag,
      craftHideId,
      craftHideType,
      inventoryItemMaxStickers
    })
  ).toEqual({
    craftAllowNametag: false,
    craftHideId: [1, 2, 3],
    craftHideType: ["weapon", "agent"],
    inventoryItemMaxStickers: CS2_MAX_STICKERS
  });
});
