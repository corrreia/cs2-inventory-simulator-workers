/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { sync } from "~/sync";
import { SyncIndicator } from "./sync-indicator";

const app = vi.hoisted(() => ({
  setInventory: vi.fn(),
  setLoadouts: vi.fn(),
  user: { id: "1" } as object | undefined
}));

vi.mock("./app-context", () => ({
  useAppContext: () => ({ setLoadouts: app.setLoadouts }),
  useInventory: () => [undefined, app.setInventory],
  useRules: () => ({
    inventoryMaxItems: 256,
    inventoryStorageUnitMaxItems: 32
  }),
  useTranslate: () => (token: string) => token,
  useUser: () => app.user
}));

const fetchMock = vi.fn();
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", fetchMock);
  sync.syncedAt = 5;
  sync.queue = [];
  app.user = { id: "1" };
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function wait() {
  act(() => root.render(<SyncIndicator />));
  await act(() => vi.advanceTimersByTimeAsync(21_000));
}

function answer() {
  return Response.json({
    inventory: null,
    loadouts: { activeLoadoutId: null, loadouts: [] },
    syncedAt: 9
  });
}

test("skins picked in the game show without reloading", async () => {
  fetchMock.mockResolvedValue(answer());
  await wait();
  expect(fetchMock).toHaveBeenCalledWith("/api/action/resync?since=5");
  expect(app.setInventory).toHaveBeenCalledOnce();
  expect(app.setLoadouts).toHaveBeenCalledOnce();
  expect(sync.syncedAt).toBe(9);
});

test("nothing new changes nothing", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await wait();
  expect(app.setInventory).not.toHaveBeenCalled();
});

test("a change made here meanwhile comes first", async () => {
  fetchMock.mockImplementation(async () => {
    sync.queue.push({ type: "remove", uid: 0 } as never);
    return answer();
  });
  await wait();
  expect(app.setInventory).not.toHaveBeenCalled();
  expect(sync.syncedAt).toBe(5);
});

test("an answer that comes after signing out is not used", async () => {
  let respond!: (response: Response) => void;
  fetchMock.mockReturnValue(
    new Promise<Response>((resolve) => {
      respond = resolve;
    })
  );
  await wait();
  app.user = undefined;
  act(() => root.render(<SyncIndicator key="again" />));
  await act(async () => respond(answer()));
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(app.setInventory).not.toHaveBeenCalled();
});

test("signed out, there is nothing to check", async () => {
  app.user = undefined;
  await wait();
  expect(fetchMock).not.toHaveBeenCalled();
});
