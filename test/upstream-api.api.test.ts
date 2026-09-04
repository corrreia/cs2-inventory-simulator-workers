import { CS2Inventory } from "@ianlucas/cs2-lib";
import { env, SELF } from "cloudflare:test";
import { beforeEach, expect, test } from "vitest";

const userId = "76561198000000042";
const apiKey = "test-api-key";

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM "ApiAuthToken"'),
    env.DB.prepare('DELETE FROM "UserInventoryRecovery"'),
    env.DB.prepare('DELETE FROM "UserPreference"'),
    env.DB.prepare('DELETE FROM "UserRule"'),
    env.DB.prepare('DELETE FROM "UserGroup"'),
    env.DB.prepare('DELETE FROM "GroupRule"'),
    env.DB.prepare('DELETE FROM "ApiCredential"'),
    env.DB.prepare('DELETE FROM "User"'),
    env.DB.prepare('DELETE FROM "Group"'),
    env.DB.prepare('DELETE FROM "Rule"')
  ]);
});

async function insertFixture({
  inventory = new CS2Inventory().stringify(),
  scope = "api,api_auth,inventory,stattrak_increment,spray_consume"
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

test("health and public inventory endpoints keep their HTTP contracts", async () => {
  const inventory = {
    items: {
      "0": { id: 360, seed: 42, statTrak: 5, updatedAt: 80833300, wear: 0.1 }
    },
    version: 2
  };
  await insertFixture({ inventory: JSON.stringify(inventory) });

  const health = await SELF.fetch("https://inventory.example/healthz");
  expect(health.status).toBe(200);
  expect(await health.text()).toBe("Supposedly healthy");

  const response = await SELF.fetch(
    `https://inventory.example/api/inventory/${userId}.json`
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(await response.json()).toEqual(inventory);

  for (const version of ["v4", "v5"]) {
    const equipped = await SELF.fetch(
      `https://inventory.example/api/equipped/${version}/${userId}.json`
    );
    expect(equipped.status).toBe(200);
    expect(await equipped.json()).toEqual({
      agents: {},
      ctWeapons: {},
      gloves: {},
      knives: {},
      tWeapons: {}
    });
  }
});

test("Bearer-protected user endpoints preserve authorization and response shapes", async () => {
  await insertFixture();

  const unauthorized = await SELF.fetch(
    `https://inventory.example/api/user/${userId}`
  );
  expect(unauthorized.status).toBe(400);

  const headers = { Authorization: `Bearer ${apiKey}` };
  const user = await SELF.fetch(
    `https://inventory.example/api/user/${userId}`,
    { headers }
  );
  expect(user.status).toBe(200);
  expect(await user.json()).toMatchObject({
    avatar: "https://example.com/avatar.png",
    groups: [],
    id: userId,
    name: "API Fixture"
  });

  const users = await SELF.fetch("https://inventory.example/api/users", {
    headers
  });
  expect(users.status).toBe(200);
  expect(await users.json()).toMatchObject({
    controls: { count: 1, size: 1 },
    results: [{ groups: [], id: userId, name: "API Fixture" }]
  });
});

test("API-key inventory mutations preserve status codes and public output", async () => {
  await insertFixture({ scope: "inventory" });

  const wrongKey = await SELF.fetch(
    jsonRequest("/api/add-item", {
      apiKey: "wrong",
      inventoryItem: { id: 360 },
      userId
    })
  );
  expect(wrongKey.status).toBe(401);

  const added = await SELF.fetch(
    jsonRequest("/api/add-item", {
      apiKey,
      inventoryItem: { id: 360 },
      userId
    })
  );
  expect(added.status).toBe(204);

  const inventory = await SELF.fetch(
    `https://inventory.example/api/inventory/${userId}.json`
  );
  const body = (await inventory.json()) as { items: Record<string, unknown> };
  expect(Object.keys(body.items)).toHaveLength(1);
});

test("add-container serves the explicitly requested static language", async () => {
  await insertFixture({ scope: "inventory" });
  const response = await SELF.fetch(
    jsonRequest("/api/add-container", {
      apiKey,
      language: "french",
      name: "Kilowatt",
      userId,
      weapon: true
    })
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    id: 11422,
    name: "Conteneur | Caisse Kilowatt"
  });
});

test("mutation and sign-in endpoints preserve authorization failures", async () => {
  await insertFixture({ scope: "inventory" });
  for (const path of [
    "/api/increment-item-stattrak",
    "/api/consume-item-spray"
  ]) {
    const response = await SELF.fetch(
      jsonRequest(path, { apiKey: "wrong", targetUid: 0, userId })
    );
    expect(response.status).toBe(401);
  }

  const signIn = await SELF.fetch(
    jsonRequest("/api/sign-in", { apiKey: "wrong", userId })
  );
  expect(signIn.status).toBe(401);

  const callback = await SELF.fetch(
    "https://inventory.example/api/sign-in/callback?token=invalid",
    { redirect: "manual" }
  );
  expect(callback.status).toBe(302);
  expect(callback.headers.get("location")).toBe("/");
});
