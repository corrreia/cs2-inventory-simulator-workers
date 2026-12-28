import {
  CS2Economy,
  CS2Inventory,
  CS2Team,
  CS2_ITEMS,
  ensure
} from "@ianlucas/cs2-lib";
import { english } from "@ianlucas/cs2-lib/translations/english";
import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, test } from "vitest";
import { SyncAction } from "../app/data/sync";
import { createDefaultLoadout } from "../app/shared/loadout";
import { applyLoadoutAction } from "../app/shared/user-loadouts";

CS2Economy.load({ items: CS2_ITEMS, language: english });

const userId = "76561198000000042";
const apiKey = "test-api-key";

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM "UserInventoryRecovery"'),
    env.DB.prepare('DELETE FROM "UserPreference"'),
    env.DB.prepare('DELETE FROM "UserRule"'),
    env.DB.prepare('DELETE FROM "UserGroup"'),
    env.DB.prepare('DELETE FROM "GroupRule"'),
    env.DB.prepare('DELETE FROM "ApiCredential"'),
    env.DB.prepare('DELETE FROM "UserLoadout"'),
    env.DB.prepare('DELETE FROM "User"'),
    env.DB.prepare('DELETE FROM "Group"'),
    env.DB.prepare('DELETE FROM "Rule"')
  ]);
});

async function insertFixture({
  inventory = new CS2Inventory().stringify(),
  scope = "stattrak_increment"
} = {}) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO "User"
        ("id", "avatar", "createdAt", "inventoryRevision", "lastSeenAt", "name", "rawInventory", "syncedAt", "updatedAt")
       VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)`
    ).bind(
      userId,
      "https://example.com/avatar.png",
      now,
      now,
      "API Fixture",
      inventory,
      now,
      now
    ),
    env.DB.prepare(
      `INSERT INTO "ApiCredential"
        ("apiKey", "comment", "createdAt", "scope", "updatedAt")
       VALUES (?, ?, ?, ?, ?)`
    ).bind(apiKey, "test", now, scope, now)
  ]);
}

function jsonRequest(path: string, body: unknown) {
  return new Request(`https://inventory.example${path}`, {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST"
  });
}

const AK47_SKIN_ID = 214;
const CHICKEN_ID = ensure(
  CS2Economy.itemsAsArray.find((item) => item.isPet() && !item.isChickenEgg())
).id;

function createTestInventory() {
  return new CS2Inventory()
    .add({ id: AK47_SKIN_ID, seed: 42, statTrak: 0, wear: 0.1 })
    .add({ id: CHICKEN_ID });
}

/** What the site stores when both items are placed in the loadout in use. */
async function insertLoadout(inventory: CS2Inventory) {
  const { loadouts } = applyLoadoutAction(
    {
      activeLoadoutId: null,
      loadouts: [{ id: "loadout", loadout: createDefaultLoadout(), name: "1" }]
    },
    {
      id: "loadout",
      item: { type: "inventory", uid: 0 },
      slot: "rifle1",
      team: CS2Team.T,
      type: SyncAction.LoadoutPlace
    },
    { inventory, maxLoadouts: 10 }
  );
  const loadout = {
    ...loadouts[0].loadout,
    pet: { type: "inventory", uid: 1 },
    version: 1
  };
  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO "UserLoadout" ("data", "id", "name", "userId") VALUES (?, ?, ?, ?)'
    ).bind(JSON.stringify(loadout), "loadout", "1", userId),
    env.DB.prepare('UPDATE "User" SET "activeLoadoutId" = ?').bind("loadout")
  ]);
}

async function getEquipped() {
  const response = await SELF.fetch(
    `https://inventory.example/api/equipped/v5/${userId}.json`
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/json");
  return (await response.json()) as {
    pet?: { uid: number };
    tWeapons: Record<string, { stattrak: number; uid: number }>;
  };
}

test("the health check answers", async () => {
  const health = await SELF.fetch("https://inventory.example/healthz");
  expect(health.status).toBe(200);
  expect(await health.text()).toBe("Supposedly healthy");
});

test("nothing equipped is an empty answer", async () => {
  await insertFixture();
  expect(await getEquipped()).toEqual({
    agents: {},
    ctWeapons: {},
    gloves: {},
    knives: {},
    tWeapons: {}
  });
});

test("the game server gets the loadout in use and counts its StatTrak", async () => {
  const inventory = createTestInventory();
  await insertFixture({ inventory: inventory.stringify() });
  await insertLoadout(inventory);

  const before = await getEquipped();
  expect(before.tWeapons["7"]).toMatchObject({ stattrak: 0, uid: 0 });
  expect(before.pet).toMatchObject({ uid: 1 });

  const wrongKey = await SELF.fetch(
    jsonRequest("/api/increment-item-stattrak", {
      apiKey: "wrong",
      targetUid: 0,
      userId
    })
  );
  expect(wrongKey.status).toBe(401);

  const increment = await SELF.fetch(
    jsonRequest("/api/increment-item-stattrak", {
      apiKey,
      targetUid: 0,
      userId
    })
  );
  expect(increment.status).toBe(204);
  expect((await getEquipped()).tWeapons["7"].stattrak).toBe(1);
});

test("the endpoints that were removed are gone", async () => {
  await insertFixture();
  for (const path of ["/api/add-container", "/api/add-item", "/api/sign-in"]) {
    const response = await SELF.fetch(jsonRequest(path, { apiKey, userId }));
    expect(response.status).toBeGreaterThanOrEqual(400);
  }
});
