/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import process from "node:process";
import pg from "pg";

const { Client } = pg;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must point to the source PostgreSQL database.");
}

const output = process.argv[2] ?? "drizzle/import.json";
const manifestOutput = `${output}.manifest.json`;
const MAX_D1_ROW_BYTES = 2_000_000;

const tables: Array<{
  name: string;
  columns: string[];
  orderBy: string[];
  transform?: (row: Record<string, unknown>) => Record<string, unknown>;
}> = [
  {
    name: "User",
    columns: [
      "id",
      "avatar",
      "createdAt",
      "inventoryRevision",
      "lastSeenAt",
      "name",
      "rawInventory",
      "syncedAt",
      "updatedAt"
    ],
    orderBy: ["id"],
    transform: (row) => ({ ...row, inventoryRevision: 0 })
  },
  {
    name: "ApiCredential",
    columns: ["apiKey", "comment", "createdAt", "scope", "updatedAt"],
    orderBy: ["apiKey"]
  },
  { name: "Rule", columns: ["name", "type", "value"], orderBy: ["name"] },
  { name: "Group", columns: ["id", "priority"], orderBy: ["id"] },
  {
    name: "UserPreference",
    columns: [
      "background",
      "hideFilters",
      "hideFreeItems",
      "hideNewItemLabel",
      "language",
      "prefer2dStickerEditor",
      "statsForNerds",
      "userId"
    ],
    orderBy: ["userId"]
  },
  {
    name: "UserInventoryRecovery",
    columns: ["changes", "createdAt", "id", "rawInventory", "reason", "userId"],
    orderBy: ["id"]
  },
  {
    name: "UserRule",
    columns: ["name", "userId", "value"],
    orderBy: ["name", "userId"]
  },
  {
    name: "UserGroup",
    columns: ["groupId", "userId"],
    orderBy: ["groupId", "userId"]
  },
  {
    name: "GroupRule",
    columns: ["groupId", "name", "value"],
    orderBy: ["groupId", "name"]
  }
];

function d1Value(value: unknown) {
  return value instanceof Date ? value.getTime() : value;
}

const client = new Client({ connectionString: databaseUrl });
await client.connect();
try {
  const exported: {
    version: 1;
    tables: Array<{ name: string; columns: string[]; rows: unknown[][] }>;
  } = { version: 1, tables: [] };
  const manifest: Record<string, unknown> = { tables: {} };

  for (const table of tables) {
    const sourceColumns = table.columns.filter(
      (column) => column !== "inventoryRevision"
    );
    const result = await client.query(
      `SELECT ${sourceColumns.map((column) => `"${column}"`).join(", ")} FROM "${table.name}" ORDER BY ${table.orderBy.map((column) => `"${column}"`).join(", ")}`
    );
    const inventoryHashes: Record<string, string> = {};
    const rows = (result.rows as Array<Record<string, unknown>>).map(
      (sourceRow) => {
        const row = table.transform?.(sourceRow) ?? sourceRow;
        if (table.name === "User") {
          inventoryHashes[String(row.id)] = createHash("sha256")
            .update(
              typeof row.rawInventory === "string" ? row.rawInventory : ""
            )
            .digest("hex");
        }
        const values = table.columns.map((column) => d1Value(row[column]));
        const size = Buffer.byteLength(JSON.stringify(values));
        if (size >= MAX_D1_ROW_BYTES) {
          throw new Error(
            `${table.name} row ${String(row.id ?? row.userId ?? "unknown")} is ${size} bytes, exceeding D1's 2 MB row limit.`
          );
        }
        return values;
      }
    );
    exported.tables.push({ columns: table.columns, name: table.name, rows });
    (manifest.tables as Record<string, unknown>)[table.name] = {
      rows: result.rowCount,
      ...(table.name === "User" ? { inventoryHashes } : {})
    };
  }

  await writeFile(output, `${JSON.stringify(exported)}\n`);
  await writeFile(manifestOutput, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${output} and ${manifestOutput}.`);
} finally {
  await client.end();
}
