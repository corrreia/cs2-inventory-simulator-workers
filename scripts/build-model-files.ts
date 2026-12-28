/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Writes where the bucket's models differ from the ones the published cs2-lib
// names, which come from an older version of the game. Only file names.
// Usage: CS2_LIB_DIR=<cs2-lib checkout> npx tsx scripts/build-model-files.ts
import { CS2_ITEMS } from "@ianlucas/cs2-lib";
import { CS2_MODEL_MATERIALS } from "@ianlucas/cs2-lib/model-materials";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SHOWN: string[] = ["agent", "glove", "melee", "pet", "weapon"];
const lib = process.env.CS2_LIB_DIR;
if (lib === undefined) {
  throw new Error("Set CS2_LIB_DIR to a cs2-lib checkout with extracted data.");
}
const read = (name: string) =>
  JSON.parse(readFileSync(join(lib, "scripts/data", name), "utf8"));
const extracted = new Map<number, string | undefined>(
  read("items.json").map((item: { id: number; modelPath?: string }) => [
    item.id,
    item.modelPath
  ])
);
const extractedMaterials: Record<string, unknown> = read(
  "model-materials.json"
);
const published: Record<string, unknown> = CS2_MODEL_MATERIALS;

const paths: Record<string, string> = {};
const materials: Record<string, unknown> = {};
for (const { id, modelPath, type } of CS2_ITEMS) {
  if (!SHOWN.includes(type) || modelPath === undefined) {
    continue;
  }
  const path = extracted.get(id) ?? modelPath;
  if (path !== modelPath) {
    paths[modelPath] = path;
  }
  if (
    JSON.stringify(published[path]) !== JSON.stringify(extractedMaterials[path])
  ) {
    materials[path] = extractedMaterials[path];
  }
}
writeFileSync(
  "app/model-viewer/model-files.json",
  JSON.stringify({ materials, paths }, null, 2) + "\n"
);
console.log(
  `${Object.keys(paths).length} models moved, ${Object.keys(materials).length} with other materials.`
);
