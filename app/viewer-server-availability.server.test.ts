/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/env.server", () => ({ VIEWER_EMBED_URL: undefined }));

const ruleState = vi.hoisted(() => ({
  callbackUrl: "https://inventory.example.com/sign-in/steam/callback",
  key: ""
}));
vi.mock("~/models/rule.server", () => ({
  steamCallbackUrl: { get: async () => ruleState.callbackUrl },
  viewerKey: { get: async () => ruleState.key }
}));

const CATALOG = { maxId: 10, holes: [[2, 3]] };
const AVAILABLE = { available: true, catalog: CATALOG };

const CATALOG_REFRESH_MS = 300_000;
const RATE_LIMIT_REFRESH_MS = 60_000;
const RETRY_MS = 30_000;

type Handler = () => Response | Promise<Response>;

const healthyCatalog = () => Response.json(CATALOG);
const healthyQuota = () =>
  Response.json({ limit: 1000, remaining: 900, resetAt: null });

// Routes fetches by endpoint; each handler may be swapped mid-test.
function stubViewer(handlers: { catalog?: Handler; rateLimit?: Handler }) {
  const fetchMock = vi.fn(async (input: unknown) => {
    const url = String(input);
    const handler = url.endsWith("/api/catalog")
      ? handlers.catalog
      : handlers.rateLimit;
    if (handler === undefined) {
      throw new Error(`unexpected fetch ${url}`);
    }
    return await handler();
  });
  vi.stubGlobal("fetch", fetchMock);
  return (endpoint: string) =>
    fetchMock.mock.calls.filter(([input]) => String(input).endsWith(endpoint))
      .length;
}

let getViewerServerStatus: (typeof import("./viewer-server-availability.server"))["getViewerServerStatus"];

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  ruleState.callbackUrl =
    "https://inventory.example.com/sign-in/steam/callback";
  ruleState.key = "";
  // The answers are kept for the isolate, so each test gets a new one.
  vi.resetModules();
  ({ getViewerServerStatus } =
    await import("./viewer-server-availability.server"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The first request after `ms` starts a refresh; the next one sees it. */
async function getRefreshedStatus(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  await getViewerServerStatus(true);
  await vi.advanceTimersByTimeAsync(0);
  return await getViewerServerStatus(true);
}

describe("getViewerServerStatus", () => {
  it("reports disabled without asking the viewer", async () => {
    const calls = stubViewer({});
    expect(await getViewerServerStatus(false)).toEqual({
      available: false,
      reason: "disabled"
    });
    expect(calls("")).toBe(0);
  });

  it("waits for the first answers and then ships the catalog", async () => {
    const calls = stubViewer({
      catalog: healthyCatalog,
      rateLimit: healthyQuota
    });
    expect(await getViewerServerStatus(true)).toEqual(AVAILABLE);
    expect(await getViewerServerStatus(true)).toEqual(AVAILABLE);
    expect(calls("/api/catalog")).toBe(1);
    expect(calls("/api/rate-limit")).toBe(1);
  });

  it("doesn't hold the page for a viewer that doesn't answer", async () => {
    stubViewer({
      catalog: () => new Promise(() => {}),
      rateLimit: healthyQuota
    });
    const status = getViewerServerStatus(true);
    await vi.advanceTimersByTimeAsync(1_500);
    expect(await status).toEqual({ available: false, reason: "pending" });
  });

  it("skips the rate limit check with a partner key", async () => {
    ruleState.key = "partner";
    const calls = stubViewer({ catalog: healthyCatalog });
    expect(await getViewerServerStatus(true)).toEqual(AVAILABLE);
    expect(calls("/api/rate-limit")).toBe(0);
  });

  it("skips the rate limit check on a trusted hostname", async () => {
    ruleState.callbackUrl = "http://localhost:5173/sign-in/steam/callback";
    const calls = stubViewer({ catalog: healthyCatalog });
    expect(await getViewerServerStatus(true)).toEqual(AVAILABLE);
    expect(calls("/api/rate-limit")).toBe(0);
  });

  it("refreshes the catalog on its own cycle, serving the old one meanwhile", async () => {
    let maxId = 10;
    const calls = stubViewer({
      catalog: () => Response.json({ ...CATALOG, maxId }),
      rateLimit: healthyQuota
    });
    await getViewerServerStatus(true);
    maxId = 20;
    await vi.advanceTimersByTimeAsync(CATALOG_REFRESH_MS);
    expect(await getViewerServerStatus(true)).toEqual(AVAILABLE);
    await vi.advanceTimersByTimeAsync(0);
    expect(await getViewerServerStatus(true)).toMatchObject({
      catalog: { maxId: 20 }
    });
    expect(calls("/api/catalog")).toBe(2);
  });

  it.each([
    ["an error", () => new Response(null, { status: 500 })],
    ["an invalid payload", () => Response.json({ maxId: "10" })]
  ])("reports catalog-failed for %s and retries", async (_, failing) => {
    const handlers = { catalog: failing as Handler, rateLimit: healthyQuota };
    stubViewer(handlers);
    expect(await getViewerServerStatus(true)).toEqual({
      available: false,
      reason: "catalog-failed"
    });
    handlers.catalog = healthyCatalog;
    expect(await getRefreshedStatus(RETRY_MS)).toEqual(AVAILABLE);
  });

  it("holds an exhausted quota until it resets", async () => {
    const resetAt = Date.now() + 2 * RATE_LIMIT_REFRESH_MS;
    const handlers = {
      catalog: healthyCatalog,
      rateLimit: () => Response.json({ limit: 1000, remaining: 100, resetAt })
    };
    const calls = stubViewer(handlers);
    const blocked = {
      available: false,
      reason: "rate-limit-exhausted",
      retryAt: resetAt
    };
    expect(await getViewerServerStatus(true)).toEqual(blocked);
    expect(await getRefreshedStatus(RATE_LIMIT_REFRESH_MS)).toEqual(blocked);
    expect(calls("/api/rate-limit")).toBe(1);
    handlers.rateLimit = healthyQuota;
    expect(await getRefreshedStatus(RATE_LIMIT_REFRESH_MS)).toEqual(AVAILABLE);
  });

  it("respects Retry-After when the check itself is throttled", async () => {
    stubViewer({
      catalog: healthyCatalog,
      rateLimit: () =>
        new Response(null, { headers: { "Retry-After": "42" }, status: 429 })
    });
    expect(await getViewerServerStatus(true)).toEqual({
      available: false,
      reason: "rate-limit-check-throttled",
      retryAt: Date.now() + 42_000
    });
  });

  it("reports rate-limit-check-failed when the check errors, and retries", async () => {
    const handlers: { catalog: Handler; rateLimit: Handler } = {
      catalog: healthyCatalog,
      rateLimit: () => {
        throw new Error("offline");
      }
    };
    stubViewer(handlers);
    expect(await getViewerServerStatus(true)).toMatchObject({
      available: false,
      reason: "rate-limit-check-failed"
    });
    handlers.rateLimit = healthyQuota;
    expect(await getRefreshedStatus(RETRY_MS)).toEqual(AVAILABLE);
  });
});
