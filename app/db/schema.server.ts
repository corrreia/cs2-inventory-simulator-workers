/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text
} from "drizzle-orm/sqlite-core";

const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const now = sql`(unixepoch() * 1000)`;

export const users = sqliteTable(
  "User",
  {
    id: text("id").primaryKey(),
    avatar: text("avatar").notNull(),
    createdAt: timestamp("createdAt").notNull().default(now),
    inventoryRevision: integer("inventoryRevision").notNull().default(0),
    lastSeenAt: timestamp("lastSeenAt").notNull().default(now),
    name: text("name").notNull(),
    rawInventory: text("rawInventory"),
    syncedAt: timestamp("syncedAt").notNull().default(now),
    updatedAt: timestamp("updatedAt").notNull().default(now)
  },
  (table) => [index("User_syncedAt_idx").on(table.syncedAt)]
);

export const userInventoryRecoveries = sqliteTable(
  "UserInventoryRecovery",
  {
    changes: text("changes"),
    createdAt: timestamp("createdAt").notNull().default(now),
    id: text("id").primaryKey(),
    rawInventory: text("rawInventory").notNull(),
    reason: text("reason").notNull(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" })
  },
  (table) => [index("UserInventoryRecovery_userId_idx").on(table.userId)]
);

export const userPreferences = sqliteTable("UserPreference", {
  background: text("background"),
  hideFilters: text("hideFilters"),
  hideFreeItems: text("hideFreeItems"),
  hideNewItemLabel: text("hideNewItemLabel"),
  language: text("language"),
  prefer2dStickerEditor: text("prefer2dStickerEditor"),
  statsForNerds: text("statsForNerds"),
  userId: text("userId")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" })
});

export const apiCredentials = sqliteTable("ApiCredential", {
  apiKey: text("apiKey").primaryKey(),
  comment: text("comment"),
  createdAt: timestamp("createdAt").notNull().default(now),
  scope: text("scope"),
  updatedAt: timestamp("updatedAt").notNull().default(now)
});

export const apiAuthTokens = sqliteTable(
  "ApiAuthToken",
  {
    createdAt: timestamp("createdAt").notNull().default(now),
    credentialApiKey: text("credentialApiKey")
      .notNull()
      .references(() => apiCredentials.apiKey, { onDelete: "cascade" }),
    token: text("token").primaryKey(),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" })
  },
  (table) => [index("ApiAuthToken_userId_idx").on(table.userId)]
);

export const rules = sqliteTable("Rule", {
  name: text("name").primaryKey(),
  type: text("type").notNull().default("string"),
  value: text("value").notNull()
});

export const userRules = sqliteTable(
  "UserRule",
  {
    name: text("name")
      .notNull()
      .references(() => rules.name, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    value: text("value").notNull()
  },
  (table) => [primaryKey({ columns: [table.name, table.userId] })]
);

export const groups = sqliteTable("Group", {
  id: text("id").primaryKey(),
  priority: integer("priority").notNull().default(0)
});

export const userGroups = sqliteTable(
  "UserGroup",
  {
    groupId: text("groupId")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" })
  },
  (table) => [primaryKey({ columns: [table.groupId, table.userId] })]
);

export const groupRules = sqliteTable(
  "GroupRule",
  {
    groupId: text("groupId")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    name: text("name")
      .notNull()
      .references(() => rules.name, { onDelete: "cascade" }),
    value: text("value").notNull()
  },
  (table) => [primaryKey({ columns: [table.groupId, table.name] })]
);

export type UserRow = typeof users.$inferSelect;
