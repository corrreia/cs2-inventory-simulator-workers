/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { env } from "cloudflare:workers";

export interface RateLimit {
  binding: "SPRAY_RATE_LIMITER" | "STATTRAK_RATE_LIMITER";
  limit: number;
  period: 10 | 60;
}

export const STATTRAK_INCREMENT_RATE_LIMIT: RateLimit = {
  binding: "STATTRAK_RATE_LIMITER",
  limit: 17,
  period: 60
};

export const SPRAY_CONSUME_RATE_LIMIT: RateLimit = {
  binding: "SPRAY_RATE_LIMITER",
  limit: 2,
  period: 60
};

export async function consumeRateLimitToken(key: string, rateLimit: RateLimit) {
  const limiter =
    rateLimit.binding === "STATTRAK_RATE_LIMITER"
      ? env.STATTRAK_RATE_LIMITER
      : env.SPRAY_RATE_LIMITER;
  return (await limiter.limit({ key })).success;
}

export async function consumeImportRateLimit(key: string) {
  return (await env.IMPORT_RATE_LIMITER.limit({ key })).success;
}
