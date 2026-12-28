import { env } from "cloudflare:test";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { MODELS_PREFIX, serveModel } from "../workers/models";

const KEY = "models/box_12345678.glb";
const pending: Promise<unknown>[] = [];
let count = 0;

/** A host of its own, so each test starts with an empty cache. */
function getUrl(key = KEY) {
  return `https://site-${count}.test${MODELS_PREFIX}${key}`;
}

async function request(url: string, init?: RequestInit, bucket = env.MODELS) {
  const response = await serveModel(
    new Request(url, init),
    { MODELS: bucket },
    { waitUntil: (promise) => void pending.push(promise) }
  );
  return response;
}

const settle = () => Promise.all(pending.splice(0));

beforeAll(async () => {
  await env.MODELS.put(KEY, "a model", {
    httpMetadata: { contentType: "model/gltf-binary" }
  });
  await env.MODELS.put("private/notes.json", "{}");
});

beforeEach(() => {
  count++;
});

test("serves an object with its type, its ETag and a long cache", async () => {
  const response = await request(getUrl());
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("a model");
  expect(response.headers.get("content-type")).toBe("model/gltf-binary");
  expect(response.headers.get("content-length")).toBe("7");
  expect(response.headers.get("etag")).toMatch(/^"[0-9a-f]+"$/);
  expect(response.headers.get("cache-control")).toBe(
    "public, max-age=31536000, immutable"
  );
  await settle();
});

test("answers HEAD without a body", async () => {
  const response = await request(getUrl(), { method: "HEAD" });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("model/gltf-binary");
  expect(await response.text()).toBe("");
});

test.each([false, true])(
  "answers 304 to a known ETag (cached: %s)",
  async (cached) => {
    const etag = (await env.MODELS.head(KEY))?.httpEtag ?? "";
    if (cached) {
      await (await request(getUrl())).text();
      await settle();
    }
    for (const known of [etag, `W/${etag}`, `"other", ${etag}`]) {
      const response = await request(getUrl(), {
        headers: { "if-none-match": known }
      });
      expect(response.status).toBe(304);
      expect(response.headers.get("etag")).toContain(etag);
      expect(await response.text()).toBe("");
    }
    const changed = await request(getUrl(), {
      headers: { "if-none-match": '"other"' }
    });
    expect(changed.status).toBe(200);
    expect(await changed.text()).toBe("a model");
    await settle();
  }
);

test("reads the bucket once, whatever the query", async () => {
  const get = vi.fn(env.MODELS.get.bind(env.MODELS));
  const bucket = { get } as unknown as R2Bucket;
  await (await request(getUrl(), undefined, bucket)).text();
  await settle();
  const second = await request(`${getUrl()}?again`, undefined, bucket);
  expect(await second.text()).toBe("a model");
  expect(get).toHaveBeenCalledTimes(1);
});

test.each([
  "models/missing_12345678.glb",
  "",
  "models/",
  "models",
  "private/notes.json",
  "models/%2e%2e/private/notes.json",
  "models/box_12345678.glb/"
])("answers 404 to %j", async (key) => {
  const response = await request(getUrl(key));
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
});

test.each(["POST", "PUT", "DELETE", "PATCH"])("refuses %s", async (method) => {
  const response = await request(getUrl(), { method });
  expect(response.status).toBe(405);
  expect(response.headers.get("allow")).toBe("GET, HEAD");
  expect(await env.MODELS.head(KEY)).not.toBeNull();
});
