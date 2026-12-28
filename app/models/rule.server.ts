/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  assert,
  CS2_MAX_PATCHES,
  CS2_MAX_STICKERS,
  fail
} from "@ianlucas/cs2-lib";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "~/db.server";
import {
  groupRules,
  groups,
  rules,
  userGroups,
  userRules
} from "~/db/schema.server";
import { STEAM_API_KEY, STEAM_CALLBACK_URL, VIEWER_KEY } from "~/env.server";
import { getRequestContext } from "~/request-context.server";
import { resolveLimit } from "~/shared/number";

type RuleValues<T extends Record<string, Rule<string, unknown>>> = {
  [K in keyof T]: T[K]["defaultValue"];
};

class RuleFor<RuleValue> {
  constructor(private value: Promise<RuleValue>) {}

  async get() {
    return await this.value;
  }

  async truthy() {
    assert((await this.value) === true);
  }

  async notContains(what: unknown) {
    const value = await this.value;
    assert(Array.isArray(value));
    assert(!value.includes(what));
  }
}

// A page needs dozens of rules, so they are all read at once and kept for the
// request. They aren't filtered by name: D1 allows 100 bound values per query.
function loadRuleStrings(userId?: string) {
  const cache = getRequestContext()?.ruleValues;
  const cacheKey = userId ?? "";
  const cached = cache?.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }
  const values = queryRuleStrings(userId);
  cache?.set(cacheKey, values);
  return values;
}

async function queryRuleStrings(userId?: string) {
  const [ruleRows, groupRows, userRows] = await Promise.all([
    db.select({ name: rules.name, value: rules.value }).from(rules),
    // Later rows win, so each rule ends up with the override of the
    // highest-priority group that has one.
    userId !== undefined
      ? db
          .select({ name: groupRules.name, value: groupRules.value })
          .from(groupRules)
          .innerJoin(userGroups, eq(userGroups.groupId, groupRules.groupId))
          .innerJoin(groups, eq(groups.id, groupRules.groupId))
          .where(eq(userGroups.userId, userId))
          .orderBy(asc(groups.priority), desc(groups.id))
      : [],
    userId !== undefined
      ? db
          .select({ name: userRules.name, value: userRules.value })
          .from(userRules)
          .where(eq(userRules.userId, userId))
      : []
  ]);
  return new Map(
    [...ruleRows, ...groupRows, ...userRows].map(({ name, value }) => [
      name,
      value
    ])
  );
}

export class Rule<RuleName extends string, RuleValue> {
  static instances: Rule<string, unknown>[] = [];
  public defaultValue: RuleValue;
  public name: RuleName;
  public ruleType: RuleValue extends string
    ? "string"
    : RuleValue extends number
      ? "number"
      : RuleValue extends boolean
        ? "boolean"
        : RuleValue extends string[]
          ? "string-array"
          : RuleValue extends number[]
            ? "number-array"
            : never;
  private transform?: (value: unknown) => unknown;

  constructor({
    defaultValue,
    name,
    transform,
    type
  }: {
    defaultValue: RuleValue;
    name: RuleName;
    transform?: (value: RuleValue) => RuleValue;
    type: Rule<RuleName, RuleValue>["ruleType"];
  }) {
    this.defaultValue = defaultValue;
    this.name = name;
    this.transform = transform as ((value: unknown) => unknown) | undefined;
    this.ruleType = type;
    Rule.instances.push(this);
  }

  private toValue(str: string): RuleValue {
    switch (this.ruleType) {
      case "string":
        return str as RuleValue;
      case "number":
        return Number(str) as RuleValue;
      case "boolean":
        return (str === "true") as RuleValue;
      case "string-array":
        return str
          .split(";")
          .map((value) => value.trim())
          .filter((value) => value !== "") as RuleValue;
      case "number-array":
        return str
          .split(";")
          .map((value) => value.trim())
          .filter((value) => value !== "")
          .map(Number) as RuleValue;
      default:
        fail();
    }
  }

  serialize(value: RuleValue) {
    let strValue = String(value);
    switch (this.ruleType) {
      case "number":
        assert(strValue.match(/^-?\d+$/) !== null);
        break;
      case "boolean":
        assert(strValue === "true" || strValue === "false");
        break;
      case "string-array": {
        const parsed = z.array(z.string()).safeParse(value);
        assert(parsed.success);
        strValue = parsed.data.join(";");
        break;
      }
      case "number-array": {
        const parsed = z.array(z.number()).safeParse(value);
        assert(parsed.success);
        strValue = parsed.data.join(";");
        break;
      }
    }
    return strValue;
  }

  resolve(value?: string): RuleValue {
    const parsed =
      value === undefined ? this.defaultValue : this.toValue(value);
    return this.transform === undefined
      ? parsed
      : (this.transform(parsed) as RuleValue);
  }

  async register() {
    await db
      .insert(rules)
      .values({
        name: this.name,
        type: this.ruleType,
        value: this.serialize(this.defaultValue)
      })
      .onConflictDoNothing({ target: rules.name });
  }

  async set(value: RuleValue) {
    const serialized = this.serialize(value);
    await db
      .insert(rules)
      .values({ name: this.name, type: this.ruleType, value: serialized })
      .onConflictDoUpdate({
        target: rules.name,
        set: { type: this.ruleType, value: serialized }
      });
  }

  static async getMany<T extends Record<string, Rule<string, unknown>>>(
    rules: T,
    userId?: string
  ): Promise<RuleValues<T>> {
    const values = await loadRuleStrings(userId);
    return Object.fromEntries(
      Object.entries(rules).map(([key, rule]) => [
        key,
        rule.resolve(values.get(rule.name))
      ])
    ) as RuleValues<T>;
  }

  async get() {
    return (await Rule.getMany({ rule: this })).rule;
  }

  for(userId: string): RuleFor<RuleValue> {
    return new RuleFor(
      Rule.getMany({ rule: this }, userId).then(({ rule }) => rule)
    );
  }
}

export const inventoryMaxItems = new Rule({
  name: "inventoryMaxItems",
  type: "number",
  defaultValue: 256
});

export const inventoryStorageUnitMaxItems = new Rule({
  name: "inventoryStorageUnitMaxItems",
  type: "number",
  defaultValue: 32
});

export const inventoryMaxLoadouts = new Rule({
  name: "inventoryMaxLoadouts",
  type: "number",
  defaultValue: 10
});

export const inventoryInactivityResetDays = new Rule({
  name: "inventoryInactivityResetDays",
  type: "number",
  defaultValue: 0
});

export const inventoryAllowProfile = new Rule({
  name: "inventoryAllowProfile",
  type: "boolean",
  defaultValue: true
});

export const appLogoUrl = new Rule({
  name: "appLogoUrl",
  type: "string",
  defaultValue: ""
});

export const appFaviconUrl = new Rule({
  name: "appFaviconUrl",
  type: "string",
  defaultValue: ""
});

export const appFaviconMimeType = new Rule({
  name: "appFaviconMimeType",
  type: "string",
  defaultValue: ""
});

export const appName = new Rule({
  name: "appName",
  type: "string",
  defaultValue: ""
});

export const appFooterName = new Rule({
  name: "appFooterName",
  type: "string",
  defaultValue: ""
});

export const appSeoDescription = new Rule({
  name: "appSeoDescription",
  type: "string",
  defaultValue: ""
});

export const appSeoImageUrl = new Rule({
  name: "appSeoImageUrl",
  type: "string",
  defaultValue: ""
});

export const appSeoTitle = new Rule({
  name: "appSeoTitle",
  type: "string",
  defaultValue: ""
});

export const appCountry = new Rule({
  name: "appCountry",
  type: "string",
  defaultValue: "us"
});

export const steamApiKey = new Rule({
  name: "steamApiKey",
  type: "string",
  defaultValue: STEAM_API_KEY ?? "YOUR_STEAM_API_KEY_GOES_HERE"
});

export const steamCallbackUrl = new Rule({
  name: "steamCallbackUrl",
  type: "string",
  defaultValue: STEAM_CALLBACK_URL ?? "http://localhost/sign-in/steam/callback"
});

export const inventoryItemAllowEdit = new Rule({
  name: "inventoryItemAllowEdit",
  type: "boolean",
  defaultValue: true
});

export const craftHideCategory = new Rule({
  name: "craftHideCategory",
  type: "string-array",
  defaultValue: [] as string[]
});

export const craftHideType = new Rule({
  name: "craftHideType",
  type: "string-array",
  defaultValue: [] as string[]
});

export const craftHideFilterType = new Rule({
  name: "craftHideFilterType",
  type: "string-array",
  defaultValue: [] as string[]
});

export const craftHideModel = new Rule({
  name: "craftHideModel",
  type: "string-array",
  defaultValue: [] as string[]
});

export const craftHideId = new Rule({
  name: "craftHideId",
  type: "number-array",
  defaultValue: [] as number[]
});

export const editHideCategory = new Rule({
  name: "editHideCategory",
  type: "string-array",
  defaultValue: [] as string[]
});

export const editHideType = new Rule({
  name: "editHideType",
  type: "string-array",
  defaultValue: [] as string[]
});

export const editHideModel = new Rule({
  name: "editHideModel",
  type: "string-array",
  defaultValue: [] as string[]
});

export const editHideId = new Rule({
  name: "editHideId",
  type: "number-array",
  defaultValue: [] as number[]
});

export const inventoryItemMaxPatches = new Rule({
  name: "inventoryItemMaxPatches",
  type: "number",
  defaultValue: -1,
  transform: (value) => resolveLimit(value, CS2_MAX_PATCHES)
});

export const inventoryItemMaxStickers = new Rule({
  name: "inventoryItemMaxStickers",
  type: "number",
  defaultValue: -1,
  transform: (value) => resolveLimit(value, CS2_MAX_STICKERS)
});

export const inventoryItemAllowShare = new Rule({
  name: "inventoryItemAllowShare",
  type: "boolean",
  defaultValue: true
});

export const inventoryItemEquipHideType = new Rule({
  name: "inventoryItemEquipHideType",
  type: "string-array",
  defaultValue: [] as string[]
});

export const inventoryItemEquipHideModel = new Rule({
  name: "inventoryItemEquipHideModel",
  type: "string-array",
  defaultValue: [] as string[]
});

export const appCacheInventory = new Rule({
  name: "appCacheInventory",
  type: "boolean",
  defaultValue: true
});

export const craftAllowNametag = new Rule({
  name: "craftAllowNametag",
  type: "boolean",
  defaultValue: true
});

export const craftAllowSeed = new Rule({
  name: "craftAllowSeed",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStyle = new Rule({
  name: "craftAllowStyle",
  type: "boolean",
  defaultValue: true
});

export const craftAllowUpgradeLevel = new Rule({
  name: "craftAllowUpgradeLevel",
  type: "boolean",
  defaultValue: true
});

export const craftAllowWear = new Rule({
  name: "craftAllowWear",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStatTrak = new Rule({
  name: "craftAllowStatTrak",
  type: "boolean",
  defaultValue: true
});

export const craftAllowSouvenir = new Rule({
  name: "craftAllowSouvenir",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStickers = new Rule({
  name: "craftAllowStickers",
  type: "boolean",
  defaultValue: true
});

export const craftAllowPatches = new Rule({
  name: "craftAllowPatches",
  type: "boolean",
  defaultValue: true
});

export const craftMaxQuantity = new Rule({
  name: "craftMaxQuantity",
  type: "number",
  defaultValue: 0
});

export const craftAllowStickerWear = new Rule({
  name: "craftAllowStickerWear",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStickerRotation = new Rule({
  name: "craftAllowStickerRotation",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStickerX = new Rule({
  name: "craftAllowStickerX",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStickerY = new Rule({
  name: "craftAllowStickerY",
  type: "boolean",
  defaultValue: true
});

export const craftAllowStickerSchema = new Rule({
  name: "craftAllowStickerSchema",
  type: "boolean",
  defaultValue: true
});

export const craftAllowKeychains = new Rule({
  name: "craftAllowKeychains",
  type: "boolean",
  defaultValue: true
});

export const craftAllowKeychainSeed = new Rule({
  name: "craftAllowKeychainSeed",
  type: "boolean",
  defaultValue: true
});

export const craftAllowKeychainX = new Rule({
  name: "craftAllowKeychainX",
  type: "boolean",
  defaultValue: true
});

export const craftAllowKeychainY = new Rule({
  name: "craftAllowKeychainY",
  type: "boolean",
  defaultValue: true
});

export const craftAllowKeychainZ = new Rule({
  name: "craftAllowKeychainZ",
  type: "boolean",
  defaultValue: true
});

export const editAllowNametag = new Rule({
  name: "editAllowNametag",
  type: "boolean",
  defaultValue: true
});

export const editAllowSeed = new Rule({
  name: "editAllowSeed",
  type: "boolean",
  defaultValue: true
});

export const editAllowStyle = new Rule({
  name: "editAllowStyle",
  type: "boolean",
  defaultValue: true
});

export const editAllowUpgradeLevel = new Rule({
  name: "editAllowUpgradeLevel",
  type: "boolean",
  defaultValue: true
});

export const editAllowWear = new Rule({
  name: "editAllowWear",
  type: "boolean",
  defaultValue: true
});

export const editAllowStatTrak = new Rule({
  name: "editAllowStatTrak",
  type: "boolean",
  defaultValue: true
});

export const editAllowSouvenir = new Rule({
  name: "editAllowSouvenir",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickers = new Rule({
  name: "editAllowStickers",
  type: "boolean",
  defaultValue: true
});

export const editAllowPatches = new Rule({
  name: "editAllowPatches",
  type: "boolean",
  defaultValue: true
});

export const inventoryItemAllowInspectInGame = new Rule({
  name: "inventoryItemAllowInspectInGame",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickerWear = new Rule({
  name: "editAllowStickerWear",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickerRotation = new Rule({
  name: "editAllowStickerRotation",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickerX = new Rule({
  name: "editAllowStickerX",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickerY = new Rule({
  name: "editAllowStickerY",
  type: "boolean",
  defaultValue: true
});

export const editAllowStickerSchema = new Rule({
  name: "editAllowStickerSchema",
  type: "boolean",
  defaultValue: true
});

export const editAllowKeychains = new Rule({
  name: "editAllowKeychains",
  type: "boolean",
  defaultValue: true
});

export const editAllowKeychainSeed = new Rule({
  name: "editAllowKeychainSeed",
  type: "boolean",
  defaultValue: true
});

export const editAllowKeychainX = new Rule({
  name: "editAllowKeychainX",
  type: "boolean",
  defaultValue: true
});

export const editAllowKeychainY = new Rule({
  name: "editAllowKeychainY",
  type: "boolean",
  defaultValue: true
});

export const editAllowKeychainZ = new Rule({
  name: "editAllowKeychainZ",
  type: "boolean",
  defaultValue: true
});

export const appHideLogo = new Rule({
  name: "appHideLogo",
  type: "boolean",
  defaultValue: false
});

export const appHideAuth = new Rule({
  name: "appHideAuth",
  type: "boolean",
  defaultValue: false
});

export const viewerEnabled = new Rule({
  name: "viewerEnabled",
  type: "boolean",
  defaultValue: true
});

export const viewerAttachmentsOnly = new Rule({
  name: "viewerAttachmentsOnly",
  type: "boolean",
  defaultValue: false
});

export const viewerKey = new Rule({
  name: "viewerKey",
  type: "string",
  defaultValue: VIEWER_KEY ?? ""
});

export const csFloatUrl = new Rule({
  name: "csFloatUrl",
  type: "string",
  defaultValue: ""
});

export const csFloatHeaders = new Rule({
  name: "csFloatHeaders",
  type: "string-array",
  defaultValue: []
});

export const craftAllowImportInspectLink = new Rule({
  name: "craftAllowImportInspectLink",
  type: "boolean",
  defaultValue: true
});

export const apiPublicStatTrakIncrement = new Rule({
  name: "apiPublicStatTrakIncrement",
  type: "boolean",
  defaultValue: false
});
