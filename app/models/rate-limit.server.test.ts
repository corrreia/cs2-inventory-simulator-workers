/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, expect, test, vi } from "vitest";

const { sprayLimit, statTrakLimit } = vi.hoisted(() => ({
  sprayLimit: vi.fn(async () => ({ success: true })),
  statTrakLimit: vi.fn(async () => ({ success: true }))
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    IMPORT_RATE_LIMITER: { limit: vi.fn() },
    SPRAY_RATE_LIMITER: { limit: sprayLimit },
    STATTRAK_RATE_LIMITER: { limit: statTrakLimit }
  }
}));

import {
  consumeRateLimitToken,
  SPRAY_CONSUME_RATE_LIMIT,
  STATTRAK_INCREMENT_RATE_LIMIT
} from "./rate-limit.server";

beforeEach(() => {
  sprayLimit.mockClear();
  statTrakLimit.mockClear();
});

test("uses a 17-per-minute StatTrak limit", () => {
  expect(STATTRAK_INCREMENT_RATE_LIMIT).toEqual({
    binding: "STATTRAK_RATE_LIMITER",
    limit: 17,
    period: 60
  });
});

test("uses a 2-per-minute spray limit", () => {
  expect(SPRAY_CONSUME_RATE_LIMIT).toEqual({
    binding: "SPRAY_RATE_LIMITER",
    limit: 2,
    period: 60
  });
});

test("routes rate-limit keys to the configured binding", async () => {
  await consumeRateLimitToken(
    "stattrak:user:item",
    STATTRAK_INCREMENT_RATE_LIMIT
  );
  await consumeRateLimitToken("spray:user:item", SPRAY_CONSUME_RATE_LIMIT);
  expect(statTrakLimit).toHaveBeenCalledWith({ key: "stattrak:user:item" });
  expect(sprayLimit).toHaveBeenCalledWith({ key: "spray:user:item" });
});
