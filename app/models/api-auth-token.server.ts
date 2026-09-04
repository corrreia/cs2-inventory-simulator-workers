/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { and, eq, lte } from "drizzle-orm";
import { db } from "~/db.server";
import { apiAuthTokens } from "~/db/schema.server";

export async function generateAuthToken({
  apiKey,
  userId
}: {
  apiKey: string;
  userId: string;
}) {
  const token = crypto.randomUUID();
  await db.insert(apiAuthTokens).values({
    credentialApiKey: apiKey,
    token,
    userId
  });
  return token;
}

export async function clearAuthTokens(userId: string) {
  await db.delete(apiAuthTokens).where(eq(apiAuthTokens.userId, userId));
}

export async function clearExpiredAuthTokens(userId: string) {
  await db
    .delete(apiAuthTokens)
    .where(
      and(
        eq(apiAuthTokens.userId, userId),
        lte(apiAuthTokens.createdAt, new Date(Date.now() - 60_000))
      )
    );
}

export async function getAuthTokenDetails(token: string) {
  const [details] = await db
    .select({
      createdAt: apiAuthTokens.createdAt,
      userId: apiAuthTokens.userId
    })
    .from(apiAuthTokens)
    .where(eq(apiAuthTokens.token, token))
    .limit(1);
  return {
    details,
    valid:
      details !== undefined && details.createdAt.getTime() > Date.now() - 60_000
  };
}
