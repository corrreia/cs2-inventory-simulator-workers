/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { env } from "cloudflare:workers";

export async function consumeStatTrakRateLimit(key: string) {
  return (await env.STATTRAK_RATE_LIMITER.limit({ key })).success;
}

export async function consumeImportRateLimit(key: string) {
  return (await env.IMPORT_RATE_LIMITER.limit({ key })).success;
}
