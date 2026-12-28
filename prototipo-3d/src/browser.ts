// The catalogue: categories, search and the grouped list of pictures.
import { CATEGORIES, type CatalogItem, type Category } from "./catalog";

const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/** Lowercase and without accents, so "sao" finds "São". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export class Browser {
  private category: Category = "weapon";
  private selected: number | undefined;
  private readonly search = element<HTMLInputElement>("search");
  private readonly group = element<HTMLSelectElement>("group");
  private readonly list = element("list");
  private readonly count = element("count");
  private readonly index: { item: CatalogItem; text: string }[];

  constructor(
    items: CatalogItem[],
    private readonly choose: (id: number) => void
  ) {
    // One entry per finish: its phases are chosen in the variations panel.
    const seen = new Set<string>();
    this.index = items
      .filter((item) => {
        const key = `${item.name}`;
        const repeated = item.phase !== undefined && seen.has(key);
        seen.add(key);
        return !repeated;
      })
      .map((item) => ({ item, text: plain(item.name) }));
    const tabs = element("tabs");
    for (const [category, label] of CATEGORIES) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.textContent = label;
      tab.dataset.category = category;
      tab.onclick = () => this.open(category);
      tabs.append(tab);
    }
    this.search.oninput = () => this.draw();
    this.group.onchange = () => this.draw();
    this.list.onclick = (event) => {
      const button = (event.target as HTMLElement).closest("button");
      if (button) {
        this.choose(Number(button.dataset.id));
      }
    };
  }

  private open(category: Category) {
    this.category = category;
    this.search.value = "";
    for (const tab of document.querySelectorAll<HTMLElement>("#tabs button")) {
      tab.setAttribute(
        "aria-pressed",
        String(tab.dataset.category === category)
      );
    }
    const groups = [
      ...new Set(
        this.index
          .filter(({ item }) => item.category === category)
          .map(({ item }) => item.group)
      )
    ].sort((a, b) => a.localeCompare(b));
    this.group.replaceChildren(
      new Option("Todas", ""),
      ...groups.map((name) => new Option(name))
    );
    this.group.disabled = groups.length < 2;
    this.draw();
  }

  /** Marks the item in the list, opening its category if needed. */
  select(item: CatalogItem) {
    const first =
      this.index.find(
        ({ item: other }) => item.phase && other.name === item.name
      )?.item ?? item;
    this.selected = first.id;
    if (
      (first.category !== this.category && !this.search.value) ||
      this.list.childElementCount === 0
    ) {
      this.open(first.category);
      this.list
        .querySelector("[aria-current]")
        ?.scrollIntoView({ block: "center" });
      return;
    }
    this.list.querySelector("[aria-current]")?.removeAttribute("aria-current");
    this.list
      .querySelector(`[data-id="${first.id}"]`)
      ?.setAttribute("aria-current", "true");
  }

  private draw() {
    const words = plain(this.search.value).split(/\s+/).filter(Boolean);
    const found = this.index.filter(
      ({ item, text }) =>
        // A search looks everywhere; the tabs only narrow the plain list.
        (words.length > 0 ||
          (item.category === this.category &&
            (!this.group.value || item.group === this.group.value))) &&
        words.every((word) => text.includes(word))
    );
    this.count.textContent =
      found.length === 1 ? "1 resultado" : `${found.length} resultados`;
    const groups = new Map<string, CatalogItem[]>();
    for (const { item } of found) {
      const entries = groups.get(item.group) ?? [];
      entries.push(item);
      groups.set(item.group, entries);
    }
    const nodes = [...groups]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, entries]) => {
        const section = document.createElement("section");
        const title = document.createElement("h2");
        title.textContent = name;
        const grid = document.createElement("div");
        grid.className = "grid";
        // The browser skips drawing sections off screen; it needs their size.
        section.style.setProperty(
          "--rows",
          String(Math.ceil(entries.length / 3))
        );
        grid.append(...entries.map((item) => this.card(item)));
        section.append(title, grid);
        return section;
      });
    if (nodes.length === 0) {
      const empty = document.createElement("p");
      empty.textContent = "Nada encontrado. Experimenta outro nome.";
      this.list.replaceChildren(empty);
      return;
    }
    this.list.replaceChildren(...nodes);
  }

  private card(item: CatalogItem) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = String(item.id);
    button.title = item.pending
      ? `${item.name}. Por fazer: ${item.pending.join(", ")}`
      : item.name;
    button.style.setProperty("--rarity", item.rarity);
    if (item.id === this.selected) {
      button.setAttribute("aria-current", "true");
    }
    const image = document.createElement("img");
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = `/game${item.image}`;
    const label = document.createElement("span");
    label.textContent = item.finish;
    button.append(image, label);
    if (item.pending) {
      const mark = document.createElement("i");
      mark.textContent = "Incompleta";
      button.append(mark);
    }
    return button;
  }
}
