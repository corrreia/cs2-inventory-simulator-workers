/** What the list needs to know about each item; its files load on choosing. */
export interface CatalogItem {
  id: number;
  name: string;
  /** "Redline" in "AK-47 | Redline", or the whole name. */
  finish: string;
  category: Category;
  /** The weapon, knife, glove or team it is listed under. */
  group: string;
  image?: string;
  rarity: string;
  phase?: string;
  statTrak?: boolean;
  souvenir?: boolean;
  painted?: boolean;
  wear?: [number, number];
  /** What the viewer still draws approximately for it. */
  pending?: string[];
}

export type Category = "weapon" | "melee" | "glove" | "agent" | "pet";

export const CATEGORIES: [Category, string][] = [
  ["weapon", "Armas"],
  ["melee", "Facas"],
  ["glove", "Luvas"],
  ["agent", "Agentes"],
  ["pet", "Galinhas"]
];

export async function loadCatalog(): Promise<CatalogItem[]> {
  const response = await fetch("/data/catalog");
  if (!response.ok) {
    throw new Error("O catálogo não carregou");
  }
  return response.json();
}

/** Doppler phases and the like: same item and finish, another paint. */
export const phasesOf = (items: CatalogItem[], item: CatalogItem) =>
  item.phase
    ? items.filter((other) => other.phase && other.name === item.name)
    : [];
