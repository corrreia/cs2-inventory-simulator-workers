/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { eq } from "drizzle-orm";
import { db } from "~/db.server";
import { apiCredentials } from "~/db/schema.server";

export const API_SCOPE = "api";
export const GAME_SERVER_SCOPE = "game_server";
export const STATTRAK_INCREMENT_SCOPE = "stattrak_increment";

// Only the hash is stored, so reading the database gives nobody a working key.
async function hashApiKey(apiKey: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(apiKey)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** The key in `Authorization: Bearer <key>`. */
export function getRequestApiKey(request: Request) {
  return request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
}

export async function isApiKeyValid(apiKey: string, scope?: string[]) {
  const [credential] = await db
    .select({ scope: apiCredentials.scope })
    .from(apiCredentials)
    .where(eq(apiCredentials.apiKey, await hashApiKey(apiKey)))
    .limit(1);
  if (credential === undefined) {
    return false;
  }
  const credentialScope =
    credential.scope?.split(",").map((value) => value.trim()) ?? [];
  return scope ? scope.some((value) => credentialScope.includes(value)) : true;
}
