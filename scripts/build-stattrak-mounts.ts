/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Gathers where each weapon holds its StatTrak counter in one small file, for
// the bucket: the models' own data files are 40 KB each.
// Usage: CS2_LIB_DIR=<cs2-lib checkout> npx tsx scripts/build-stattrak-mounts.ts <output.json>
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const lib = process.env.CS2_LIB_DIR;
const output = process.argv[2];
if (lib === undefined || output === undefined) {
  throw new Error("Set CS2_LIB_DIR and give the file to write.");
}
const folder = join(lib, "scripts/workdir/output/models");
const mounts: Record<string, unknown> = {};
for (const file of readdirSync(folder).sort()) {
  if (!/^weapon_.*(?<!\.collider)\.json$/.test(file)) {
    continue;
  }
  const { attachments } = JSON.parse(readFileSync(join(folder, file), "utf8"));
  const { stattrak, stattrak_legacy: legacy } = attachments ?? {};
  if (stattrak !== undefined || legacy !== undefined) {
    mounts[file.replace(".json", "")] = { legacy, stattrak };
  }
}
writeFileSync(output, JSON.stringify(mounts));
console.log(`${Object.keys(mounts).length} weapons have a place for one.`);
