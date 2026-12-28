// Builds the browser's list from cs2-lib's data. Used by vite.config.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatalogItem, Category } from "./src/catalog";

interface Item {
  id: number;
  type: string;
  parentId?: number;
  imagePath?: string;
  materialPath?: string;
  rarityColor?: string;
  alternateName?: string;
  isBase?: boolean;
  isDefault?: boolean;
  team?: number;
  wearMin?: number;
  wearMax?: number;
  containerType?: number;
  contentIds?: number[];
  specialIds?: number[];
  modelPath?: string;
  statTrakMode?: string;
}

const LISTED: string[] = ["weapon", "melee", "glove", "agent", "pet"];
const WEAPON_CASE = 0;
const SOUVENIR_CASE = 3;
/** What can't be drawn as the game does yet, by kind of item. */
const PENDING: Partial<Record<Category, string[]>> = {
  agent: ["tecido e pele do agente"],
  pet: ["brilho direcional das penas"]
};

export function buildCatalog(lib: string): CatalogItem[] {
  const read = (path: string) =>
    JSON.parse(readFileSync(join(lib, path), "utf8"));
  const items: Item[] = read("scripts/data/items.json");
  const names: Record<string, { name?: string }> = read(
    "scripts/data/english.json"
  );
  const statTrak = new Set<number>();
  const souvenir = new Set<number>();
  for (const item of items) {
    if (item.type !== "case") {
      continue;
    }
    for (const id of item.contentIds ?? []) {
      if (item.containerType === SOUVENIR_CASE) {
        souvenir.add(id);
      } else if (
        item.statTrakMode !== "excluded" &&
        (item.containerType ?? WEAPON_CASE) === WEAPON_CASE
      ) {
        statTrak.add(id);
      }
    }
  }
  const anisotropic = (path: string | undefined) => {
    if (!path) {
      return false;
    }
    const text = readFileSync(
      join(lib, "scripts/workdir/output", path),
      "utf8"
    );
    if (/"m_strName":"F_ANISOTROPIC_GLOSS"/.test(text)) {
      return true;
    }
    const paint = /"\/(materials\/[^"]+\.vmat\.json)"/.exec(text)?.[1];
    return (
      paint !== undefined &&
      /"F_ANISOTROPIC_GLOSS","m_nValue":"1"/.test(
        readFileSync(join(lib, "scripts/workdir/output", paint), "utf8")
      )
    );
  };
  return items
    .filter((item) => LISTED.includes(item.type) && item.imagePath)
    .map((item) => {
      const category = item.type as Category;
      const name = names[item.id]?.name ?? `Item ${item.id}`;
      const parent = names[item.parentId ?? -1]?.name;
      const [base, finish] = name.split(" | ");
      const painted = item.materialPath !== undefined;
      return {
        category,
        finish:
          finish ??
          (["agent", "pet"].includes(category) ? base : "Sem pintura"),
        group:
          category === "agent"
            ? item.team === 0
              ? "Terroristas"
              : "Antiterroristas"
            : category === "pet"
              ? "Galinhas"
              : (parent ?? base),
        id: item.id,
        image: item.imagePath,
        name,
        painted,
        pending:
          category === "glove" && anisotropic(item.materialPath)
            ? ["brilho anisotrópico"]
            : /egg/.test(item.modelPath ?? "")
              ? undefined
              : PENDING[category],
        phase: item.alternateName,
        rarity: item.rarityColor ?? "#b0c3d9",
        souvenir: souvenir.has(item.id) || undefined,
        statTrak:
          (category === "melee" && !item.isDefault) || statTrak.has(item.id)
            ? true
            : undefined,
        wear: painted ? [item.wearMin ?? 0, item.wearMax ?? 1] : undefined
      };
    });
}
