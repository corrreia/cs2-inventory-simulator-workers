/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  waitUntil: (promise: Promise<unknown>) => void promise
}));
vi.mock("~/env.server", () => ({ VIEWER_EMBED_URL: undefined }));

async function loadModule() {
  vi.resetModules();
  return await import("./viewer.server");
}

function okJson(body: unknown) {
  return { ok: true, json: async () => body };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resolveViewerCatalog", () => {
  it("cold resolve awaits the first fetch and returns the manifest", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => okJson({ maxId: 10, holes: [[2, 3]] }));
    vi.stubGlobal("fetch", fetchMock);
    const { resolveViewerCatalog } = await loadModule();
    expect(await resolveViewerCatalog()).toEqual({
      maxId: 10,
      holes: [[2, 3]]
    });
    expect(await resolveViewerCatalog()).toEqual({
      maxId: 10,
      holes: [[2, 3]]
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("cold resolve fails closed after the bounded wait on a hung fetch, then recovers", async () => {
    vi.useFakeTimers();
    let settleFetch: ((value: unknown) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise((resolve) => {
            settleFetch = resolve;
          })
      )
    );
    const { resolveViewerCatalog } = await loadModule();
    const cold = resolveViewerCatalog();
    await vi.advanceTimersByTimeAsync(1500);
    expect(await cold).toBeUndefined();
    settleFetch?.(okJson({ maxId: 5, holes: [] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(await resolveViewerCatalog()).toEqual({ maxId: 5, holes: [] });
  });

  it("caches a fail-closed verdict on fetch failure instead of re-awaiting every request", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => {
      throw new Error("down");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { resolveViewerCatalog } = await loadModule();
    expect(await resolveViewerCatalog()).toBeUndefined();
    expect(await resolveViewerCatalog()).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
