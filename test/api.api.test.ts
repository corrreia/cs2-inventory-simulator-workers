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
// sha256(apiKey)
const apiKeyHash =
  "4c806362b613f7496abf284146efd31da90e4b16169fe001841ca17290f427c4";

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
    ).bind(apiKeyHash, "test", now, scope, now)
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

function gameRequest(body: unknown, key?: string) {
  return SELF.fetch("https://inventory.example/api/game-skins", {
    body: JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      ...(key !== undefined ? { authorization: `Bearer ${key}` } : {})
    },
    method: "POST"
  });
}

const pick = {
  changes: [
    {
      def: 7,
      place: "weapon",
      skin: { paint: 282, seed: 1, stattrak: 0, wear: 0.2 },
      team: 2
    }
  ],
  name: "Ana",
  userId
};

test("only a game server with its key writes skins", async () => {
  await insertFixture({ scope: "stattrak_increment" });
  expect((await gameRequest(pick)).status).toBe(401);
  expect((await gameRequest(pick, "wrong")).status).toBe(401);
  expect((await gameRequest(pick, apiKeyHash)).status).toBe(401);
  expect((await gameRequest(pick, apiKey)).status).toBe(401);
  expect((await getEquipped()).tWeapons).toEqual({});
});

test("a skin picked in the game is saved, also for who never signed in", async () => {
  await insertFixture({ scope: "game_server" });
  await env.DB.prepare('DELETE FROM "User"').run();
  const response = await gameRequest(pick, apiKey);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(await getEquipped());
  const { uid } = (await getEquipped()).tWeapons["7"];

  const kills = await SELF.fetch(
    "https://inventory.example/api/increment-item-stattrak",
    {
      body: JSON.stringify({ amount: 4, targetUid: uid, userId }),
      headers: { authorization: `Bearer ${apiKey}` },
      method: "POST"
    }
  );
  expect(kills.status).toBe(204);
  expect((await getEquipped()).tWeapons["7"].stattrak).toBe(4);

  const bad = { ...pick, changes: [{ ...pick.changes[0], team: 3 }] };
  expect((await gameRequest(bad, apiKey)).status).toBe(400);
  expect((await gameRequest({ ...pick, userId: "1" }, apiKey)).status).toBe(
    400
  );
});

test("a pick is saved over an item that is no longer in the inventory", async () => {
  await insertFixture({ scope: "game_server" });
  await insertLoadout(createTestInventory());
  expect((await gameRequest(pick, apiKey)).status).toBe(200);
  expect((await getEquipped()).tWeapons["7"]).toMatchObject({ stattrak: 0 });
});

test("two servers saving at once lose nothing", async () => {
  await insertFixture({ scope: "game_server" });
  const change = (def: number, paint: number) => ({
    ...pick,
    changes: [{ def, place: "weapon", skin: { paint, wear: 0.2 }, team: 2 }]
  });
  const answers = await Promise.all([
    gameRequest(change(7, 282), apiKey),
    gameRequest(change(1, 37), apiKey)
  ]);
  expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  expect(Object.keys((await getEquipped()).tWeapons)).toEqual(["1", "7"]);
});

test("the endpoints that were removed are gone", async () => {
  await insertFixture();
  for (const path of ["/api/add-container", "/api/add-item", "/api/sign-in"]) {
    const response = await SELF.fetch(jsonRequest(path, { apiKey, userId }));
    expect(response.status).toBeGreaterThanOrEqual(400);
  }
});
