/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const apiToken = process.env.CLOUDFLARE_API_TOKEN;
const databaseId = process.env.D1_DATABASE_ID;
if (!accountId || !apiToken || !databaseId) {
  throw new Error(
    "CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, and D1_DATABASE_ID are required."
  );
}

const input = process.argv[2] ?? "drizzle/import.json";
const manifestInput = `${input}.manifest.json`;
const data = JSON.parse(await readFile(input, "utf8")) as {
  version: number;
  tables: Array<{ name: string; columns: string[]; rows: unknown[][] }>;
};
const manifest = JSON.parse(await readFile(manifestInput, "utf8")) as {
  tables: Record<
    string,
    { rows: number; inventoryHashes?: Record<string, string> }
  >;
};
if (data.version !== 1) {
  throw new Error(`Unsupported export version ${data.version}.`);
}

const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
const identifier = (value: string) => {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(value)) {
    throw new Error(`Unsafe SQL identifier: ${value}`);
  }
  return `"${value}"`;
};

type Query = { sql: string; params?: unknown[] };
type ApiResult = {
  success: boolean;
  errors?: Array<{ message: string }>;
  result?: Array<{
    success: boolean;
    meta?: { changes?: number };
    results?: unknown[];
  }>;
};

async function query(body: Query | { batch: Query[] }) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        body: JSON.stringify(body),
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json"
        },
        method: "POST"
      });
      const result = (await response.json()) as ApiResult;
      if (response.ok && result.success) {
        return result.result ?? [];
      }
      if (response.status < 500 && response.status !== 429) {
        throw new Error(
          result.errors?.map(({ message }) => message).join("; ") ||
            `Cloudflare API returned HTTP ${response.status}.`
        );
      }
      lastError = new Error(`Cloudflare API returned HTTP ${response.status}.`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
  throw lastError;
}

for (const table of data.tables) {
  const columns = table.columns.map(identifier).join(", ");
  const placeholders = table.columns.map(() => "?").join(", ");
  const sql = `INSERT OR REPLACE INTO ${identifier(table.name)} (${columns}) VALUES (${placeholders})`;
  let batch: Query[] = [];
  let batchBytes = 0;

  const flush = async () => {
    if (batch.length === 0) return;
    const results = await query({ batch });
    if (
      results.length !== batch.length ||
      results.some((result) => !result.success || result.meta?.changes !== 1)
    ) {
      throw new Error(
        `D1 did not insert every row in the ${table.name} batch.`
      );
    }
    batch = [];
    batchBytes = 0;
  };

  for (const row of table.rows) {
    const statement = { params: row, sql };
    const bytes = Buffer.byteLength(JSON.stringify(statement));
    if (batch.length >= 25 || batchBytes + bytes > 1_000_000) {
      await flush();
    }
    batch.push(statement);
    batchBytes += bytes;
  }
  await flush();
  console.log(`Imported ${table.rows.length} ${table.name} rows.`);
}

for (const [table, expected] of Object.entries(manifest.tables)) {
  const results = await query({
    sql: `SELECT COUNT(*) AS count FROM ${identifier(table)}`
  });
  const count = Number((results[0]?.results?.[0] as { count?: number })?.count);
  if (count !== expected.rows) {
    throw new Error(
      `${table}: expected ${expected.rows} rows, found ${count}.`
    );
  }
}

const inventoryHashes = manifest.tables.User?.inventoryHashes ?? {};
const inventoryEntries = Object.entries(inventoryHashes);
for (let index = 0; index < inventoryEntries.length; index += 25) {
  const chunk = inventoryEntries.slice(index, index + 25);
  const results = await query({
    batch: chunk.map(([userId]) => ({
      params: [userId],
      sql: 'SELECT "rawInventory" FROM "User" WHERE "id" = ?'
    }))
  });
  for (const [resultIndex, [userId, expectedHash]] of chunk.entries()) {
    const result = results[resultIndex];
    if (!result?.success || result.results?.length !== 1) {
      throw new Error(
        `Inventory verification found no row for user ${userId}.`
      );
    }
    const row = result.results[0] as { rawInventory: string | null };
    if (!("rawInventory" in row)) {
      throw new Error(
        `Inventory verification returned invalid data for user ${userId}.`
      );
    }
    const actualHash = createHash("sha256")
      .update(row.rawInventory ?? "")
      .digest("hex");
    if (actualHash !== expectedHash) {
      throw new Error(`Inventory verification failed for user ${userId}.`);
    }
  }
}
console.log("D1 import row counts and inventory hashes verified.");
