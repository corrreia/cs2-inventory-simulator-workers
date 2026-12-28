// Runs every weapon and knife skin's recipe and counts what the prototype
// covers. Usage: npx tsx prototipo-3d/cobertura.ts
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { missingFeatures } from "./src/features";
import { readMaterial, runRecipe, type LoadJson } from "./src/recipe";

const lib = process.env.CS2_LIB_DIR ?? join(homedir(), "Projects/cs2-lib");
const read = (path: string) =>
  JSON.parse(readFileSync(join(lib, path), "utf8"));
const loadJson: LoadJson = async (path) =>
  read(`scripts/workdir/output${path}`);

interface Item {
  id: number;
  type: string;
  parentId?: number;
  modelPath?: string;
  materialPath?: string;
  isLegacyModel?: boolean;
}
const items: Item[] = read("scripts/data/items.json");
const meshes: Record<string, Record<string, string[]>> = read(
  "scripts/data/model-materials.json"
);
const byId = new Map(items.map((item) => [item.id, item]));
const styles: Record<string, { count: number; ids: number[] }> = {};
const missing: Record<string, { count: number; ids: number[] }> = {};
const add = (table: typeof styles, name: string, id: number) => {
  const entry = (table[name] ??= { count: 0, ids: [] });
  entry.count++;
  if (entry.ids.length < 3) {
    entry.ids.push(id);
  }
};
let total = 0;
let complete = 0;
const failed: string[] = [];
for (const item of items) {
  if (!["weapon", "melee"].includes(item.type) || !item.materialPath) {
    continue;
  }
  total++;
  const model =
    item.modelPath ?? byId.get(item.parentId ?? -1)?.modelPath ?? "";
  const groups = meshes[model] ?? {};
  const body =
    groups[
      item.isLegacyModel || !("body_hd" in groups) ? "body_legacy" : "body_hd"
    ] ?? [];
  try {
    const gaps = new Set<string>();
    let style: string | undefined;
    for (const name of body) {
      const target = readMaterial(
        await loadJson(`/materials/${name}.vmat.json`)
      );
      if (/sticker_gaps/.test(name) || !target.composite_inputs) {
        continue;
      }
      const recipe = await runRecipe(
        item.materialPath,
        target,
        { seed: 1, wear: 0.1 },
        loadJson
      );
      style ??= String(recipe.color.F_PAINT_STYLE ?? 0);
      missingFeatures(recipe).forEach((gap) => gaps.add(gap));
    }
    if (style === undefined) {
      throw new Error("no paintable material");
    }
    add(styles, style, item.id);
    gaps.forEach((gap) => add(missing, gap, item.id));
    complete += gaps.size === 0 ? 1 : 0;
  } catch (error) {
    failed.push(
      `${item.id}: ${error instanceof Error ? error.message : error}`
    );
  }
}
console.log(
  JSON.stringify(
    { complete, failed: failed.length, missing, styles, total },
    null,
    1
  )
);
console.log(failed.slice(0, 10).join("\n"));
