/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { eq } from "drizzle-orm";
import { db } from "~/db.server";
import { apiCredentials } from "~/db/schema.server";

export const API_SCOPE = "api";
export const STATTRAK_INCREMENT_SCOPE = "stattrak_increment";

export async function isApiKeyValid(apiKey: string, scope?: string[]) {
  const [credential] = await db
    .select({ scope: apiCredentials.scope })
    .from(apiCredentials)
    .where(eq(apiCredentials.apiKey, apiKey))
    .limit(1);
  if (credential === undefined) {
    return false;
  }
  const credentialScope =
    credential.scope?.split(",").map((value) => value.trim()) ?? [];
  return scope ? scope.some((value) => credentialScope.includes(value)) : true;
}
