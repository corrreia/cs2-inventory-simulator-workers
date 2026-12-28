/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Makes a key for a game server. The key goes to a file only its owner can
// read, and only its hash to the SQL for the database.
//
//   tsx scripts/create-api-key.ts <key file> <sql file> [name] [scope]

import { createHash, randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const [keyFile, sqlFile, name = "game server", scope = "game_server"] =
  process.argv.slice(2);
if (keyFile === undefined || sqlFile === undefined) {
  console.error(
    "Usage: tsx scripts/create-api-key.ts <key file> <sql file> [name] [scope]"
  );
  process.exit(1);
}

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const key = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(key).digest("hex");

await writeFile(keyFile, key, { flag: "wx", mode: 0o600 });
await writeFile(
  sqlFile,
  `INSERT INTO "ApiCredential" ("apiKey", "comment", "scope") VALUES (${quote(hash)}, ${quote(name)}, ${quote(scope)});\n`
);
console.log(`Key written to ${keyFile}. Apply ${sqlFile} to the database.`);
