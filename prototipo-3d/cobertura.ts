// Runs every painted item's recipe and counts the ones whose shader variant is
// in gerado/. Usage: npx tsx prototipo-3d/cobertura.ts
// With --variantes it prints instead the list extrair-shaders reads.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { variantId, type Shader } from "../app/model-viewer/engine/composite";
import {
  readMaterial,
  runRecipe,
  type LoadJson,
  type Params
} from "../app/model-viewer/engine/recipe";

const lib = process.env.CS2_LIB_DIR ?? join(homedir(), "Projects/cs2-lib");
const generated = join(import.meta.dirname, "gerado");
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

/** What chooses the variant: the F_ switches that aren't at zero. */
const line = (shader: string, params: Params) =>
  [
    shader,
    ...Object.keys(params)
      .filter((name) => name.startsWith("F_") && Number(params[name]) !== 0)
      .sort()
      .map((name) => `S_${name.slice(2)}=${Number(params[name])}`)
  ].join(" ");

const effects = {
  F_CASE_HARDENING: "case hardening",
  F_GLITTER: "purpurina",
  F_IRIDESCENCE: "iridescência",
  F_OVERLAY_TEXTURE: "camada sobreposta",
  F_SPRAYPAINT_HALFTONE: "spray em meio-tom",
  g_flPearlescentScale: "brilho perolado"
};
const lines = new Map<string, number>();
const using: Record<string, number> = {};
const totals: Record<string, { cobertas: number; total: number }> = {};
const failed: string[] = [];
const listing = process.argv.includes("--variantes");
const shaders = new Map<string, Shader>();
const hasVariant = (name: string, params: Params) => {
  const shader: Shader =
    shaders.get(name) ??
    JSON.parse(readFileSync(join(generated, `${name}.json`), "utf8"));
  shaders.set(name, shader);
  return existsSync(
    join(generated, `${name}_${variantId(shader, params)}.json`)
  );
};
for (const item of items) {
  if (!item.materialPath || !["weapon", "melee", "glove"].includes(item.type)) {
    continue;
  }
  const count = (totals[item.type] ??= { cobertas: 0, total: 0 });
  count.total++;
  const model =
    item.modelPath ?? byId.get(item.parentId ?? -1)?.modelPath ?? "";
  const groups = meshes[model] ?? {};
  const body =
    item.type === "glove"
      ? "worldmodel"
      : item.isLegacyModel || !("body_hd" in groups)
        ? "body_legacy"
        : "body_hd";
  const shader =
    item.type === "glove" ? "csgo_customglove" : "csgo_customweapon";
  try {
    let covered = false;
    const found = new Set<string>();
    for (const name of groups[body] ?? []) {
      const target = readMaterial(
        await loadJson(`/materials/${name}.vmat.json`)
      );
      if (
        /sticker_gaps/.test(name) ||
        !(target.composite_inputs || target.composite_target)
      ) {
        continue;
      }
      const recipe = await runRecipe(
        item.materialPath,
        target,
        { seed: 1, wear: 0.1 },
        loadJson
      );
      const passes = Object.values(recipe.textures);
      for (const pass of passes) {
        const key = line(shader, pass);
        lines.set(key, (lines.get(key) ?? 0) + 1);
        for (const [name, effect] of Object.entries(effects)) {
          if (Number(recipe.material[name] ?? pass[name] ?? 0) !== 0) {
            found.add(effect);
          }
        }
      }
      covered =
        passes.length > 0 &&
        (listing || passes.every((pass) => hasVariant(shader, pass)));
      if (!covered) {
        break;
      }
    }
    if (!covered) {
      throw new Error("sem variante do shader");
    }
    count.cobertas++;
    found.forEach((effect) => (using[effect] = (using[effect] ?? 0) + 1));
  } catch (error) {
    failed.push(
      `${item.id}: ${error instanceof Error ? error.message : error}`
    );
  }
}
if (listing) {
  if (failed.length > 0) {
    console.error(`${failed.length} falhas:\n${failed.join("\n")}`);
    process.exitCode = 1;
  }
  console.log([...lines.keys()].sort().join("\n"));
} else {
  console.log(
    JSON.stringify(
      { efeitos: using, falhas: failed.length, totais: totals },
      null,
      1
    )
  );
  console.log(failed.slice(0, 10).join("\n"));
}
