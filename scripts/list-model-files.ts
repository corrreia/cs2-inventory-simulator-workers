/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Lists the extracted game files the site serves from its bucket, one
// "<key><tab><file>" per line. See docs/extracting-models.md.
// Usage: CS2_LIB_DIR=<cs2-lib checkout> npx tsx scripts/list-model-files.ts > files.tsv
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";

interface Item {
  collectionImagePath?: string;
  imagePath?: string;
  materialPath?: string;
  modelPath?: string;
  specialsImagePath?: string;
  type: string;
}

// The poses and clips the viewer plays; the bucket needs no others.
const ANIMATIONS =
  /^(?:ui_anims\.inventory_pose\.ct\.cu_ct_pose05|ui_anims\.inventory_pose\.t\.cu_t_pose04|chicken\.world\.chick_idle01|egg\.chick_egg_idle_phase02|.*pedestal_gloves.*)_[0-9a-f]+\.json$/;
const SHADERS = "prototipo-3d/gerado";
const SHADERS_PREFIX = "shaders/v1";

const lib = process.env.CS2_LIB_DIR;
if (lib === undefined) {
  throw new Error("Set CS2_LIB_DIR to a cs2-lib checkout with extracted data.");
}
const output = join(lib, "scripts/workdir/output");
const readData = (name: string) =>
  JSON.parse(readFileSync(join(lib, "scripts/data", name), "utf8"));
const items: Item[] = readData("items.json");
const modelMaterials: Record<string, Record<string, string[]>> = readData(
  "model-materials.json"
);
const allMaterials = readdirSync(join(output, "materials"));

const files = new Set<string>();
const missing = new Set<string>();

/** Whether the file is new to the list. */
function add(path: string) {
  const key = path.replace(/^\//, "");
  if (files.has(key)) {
    return false;
  }
  if (!existsSync(join(output, key))) {
    missing.add(key);
    return false;
  }
  files.add(key);
  return true;
}

/** Adds a material and, unless its model carries them, its textures. */
function addMaterial(path: string, withTextures = true) {
  if (!add(path)) {
    return;
  }
  const text = readFileSync(join(output, path), "utf8");
  for (const [, key] of text.matchAll(/"\/((?:materials|textures)\/[^"]+)"/g)) {
    if (key.startsWith("materials/")) {
      addMaterial(key, withTextures);
    } else if (withTextures) {
      add(key);
    }
  }
}

function addPetMaterials(modelPath: string) {
  const data = modelPath.replace(/\.glb$/, ".json");
  add(data);
  const { m_materialGroups: groups = [] } = JSON.parse(
    readFileSync(join(output, data), "utf8")
  );
  for (const { m_materials: materials } of groups) {
    for (const material of materials) {
      const name = basename(material, ".vmat");
      const found = allMaterials.filter(
        (file) =>
          file.startsWith(`${name}_`) &&
          /^[0-9a-f]{8}\.vmat\.json$/.test(file.slice(name.length + 1))
      );
      if (found.length !== 1) {
        throw new Error(`${found.length} materials for ${name}.`);
      }
      addMaterial(`materials/${found[0]}`);
    }
  }
}

for (const file of readdirSync(join(output, "images"))) {
  add(`images/${file}`);
}
for (const item of items) {
  for (const path of [
    item.imagePath,
    item.collectionImagePath,
    item.specialsImagePath
  ]) {
    if (path !== undefined) {
      add(path);
    }
  }
  if (item.materialPath !== undefined) {
    addMaterial(item.materialPath.slice(1));
  }
  if (item.modelPath === undefined) {
    continue;
  }
  add(item.modelPath);
  // Agents carry their own textures, so phones get a smaller copy of them.
  const isAgent = item.type === "agent";
  if (isAgent) {
    add(item.modelPath.replace("/models/", "/models/512/"));
  }
  for (const names of Object.values(modelMaterials[item.modelPath] ?? {})) {
    for (const name of names) {
      const path = `materials/${name}.vmat.json`;
      // An agent's model carries its materials; few have a file as well.
      if (!isAgent || existsSync(join(output, path))) {
        addMaterial(path, !isAgent);
      }
    }
  }
  if (["agent", "melee", "weapon"].includes(item.type)) {
    // Where stickers, charms, name tags and patches go.
    add(item.modelPath.replace(/\.glb$/, ".json"));
  }
  if (item.type === "pet") {
    addPetMaterials(item.modelPath);
  }
}
for (const file of readdirSync(join(output, "animations"))) {
  if (ANIMATIONS.test(file)) {
    add(`animations/${file}`);
  }
}

const lines = [...files].map((key) => [key, resolve(output, key)]);
if (existsSync(SHADERS)) {
  for (const file of readdirSync(SHADERS, { recursive: true })) {
    const path = resolve(SHADERS, String(file));
    if (statSync(path).isFile()) {
      lines.push([`${SHADERS_PREFIX}/${file}`, path]);
    }
  }
}
const bytes = lines.reduce((sum, [, path]) => sum + statSync(path).size, 0);
process.stdout.write(
  lines
    .map((line) => line.join("\t"))
    .sort()
    .join("\n") + "\n"
);
console.error(`${lines.length} files, ${(bytes / 1e9).toFixed(3)} GB.`);
if (missing.size > 0) {
  console.error(`Not extracted: ${[...missing].join(", ")}`);
}
