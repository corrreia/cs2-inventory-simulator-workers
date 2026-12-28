/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { eq } from "drizzle-orm";
import { db } from "~/db.server";
import { userPreferences } from "~/db/schema.server";

type UserPreferenceKeys =
  | "background"
  | "hideFilters"
  | "hideFreeItems"
  | "hideNewItemLabel"
  | "itemLanguage"
  | "language"
  | "prefer2dStickerEditor"
  | "statsForNerds";

type PreferenceValues = Partial<
  Record<UserPreferenceKeys, string | null | undefined>
>;

export async function getUserPreference(
  userId: string,
  key: UserPreferenceKeys
) {
  const [preference] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return preference?.[key] || undefined;
}

export async function getUserPreferences<Keys extends UserPreferenceKeys>(
  userId: string,
  keys: Keys[]
) {
  const [preference] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);
  return Object.fromEntries(
    keys.map((key) => [key, preference?.[key] || undefined])
  ) as { [K in Keys]: string | undefined };
}

async function upsertPreferences(userId: string, values: PreferenceValues) {
  const update = Object.fromEntries(
    Object.entries(values).filter(([, value]) => value !== undefined)
  );
  await db
    .insert(userPreferences)
    .values({ ...update, userId })
    .onConflictDoUpdate({
      target: userPreferences.userId,
      set: update
    });
}

export async function setUserPreference(
  userId: string,
  preference: UserPreferenceKeys,
  value: string | null
) {
  await upsertPreferences(userId, { [preference]: value });
}

export async function setUserPreferences(
  userId: string,
  preferences: Record<UserPreferenceKeys, string | null>
) {
  await upsertPreferences(userId, preferences);
}
