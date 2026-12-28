import { Browser } from "./browser";
import { loadCatalog, phasesOf, type CatalogItem } from "./catalog";
import { files } from "../../app/model-viewer/engine/files";
import {
  ItemModel,
  type Item,
  type Look
} from "../../app/model-viewer/engine/item-model";
import {
  Stage,
  type EnvironmentName
} from "../../app/model-viewer/engine/stage";
import { MAX_COUNT } from "../../app/model-viewer/engine/stattrak";

files.game = "/game";
files.shaders = "/shaders";
const ENVIRONMENTS: [EnvironmentName, string][] = [
  ["sky", "Céu encoberto"],
  ["studio", "Estúdio"],
  ["sunset", "Pôr do sol"]
];

const query = new URLSearchParams(location.search);
const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const WEARS: [number, string][] = [
  [0.07, "Nova de fábrica"],
  [0.15, "Pouco usada"],
  [0.38, "Testada em campo"],
  [0.45, "Bem usada"],
  [1.01, "Marcada pela batalha"]
];
const MAX_SEED = 1000;

document.body.classList.toggle("bare", query.has("bare"));
const stage = new Stage(element("stage"), { background: true });
const title = element("title");
const status = element("status");
const variations = element("variations");
const small = element<HTMLInputElement>("small");
small.checked = query.get("res") === "512";

let items: CatalogItem[] = [];
let browser: Browser | undefined;
let current: CatalogItem | undefined;
let model: ItemModel | undefined;
let version: "" | "StatTrak™" | "Souvenir" = "";
let kills = 0;
let generation = 0;
const look: Look = { attributes: {}, seed: 1, style: 0, wear: 0 };

function field(label: string, control: HTMLElement, value?: HTMLElement) {
  const wrapper = document.createElement("label");
  const caption = document.createElement("span");
  caption.textContent = label;
  if (value) {
    caption.append(" ", value);
  }
  wrapper.append(caption, control);
  return wrapper;
}

function slider(
  label: string,
  range: { min: number; max: number; step: number; value: number },
  describe: (value: number) => string,
  change: (value: number) => void
) {
  const input = document.createElement("input");
  input.type = "range";
  for (const key of ["min", "max", "step", "value"] as const) {
    input[key] = String(range[key]);
  }
  const output = document.createElement("output");
  output.textContent = describe(range.value);
  input.oninput = () => {
    output.textContent = describe(Number(input.value));
    change(Number(input.value));
  };
  return field(label, input, output);
}

/** A row of exclusive choices. */
function choices<T extends string | number>(
  label: string,
  options: [T, string][],
  chosen: T,
  change: (value: T) => void
) {
  const group = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = label;
  group.append(legend);
  for (const [value, text] of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.setAttribute("aria-pressed", String(value === chosen));
    button.onclick = () => {
      group
        .querySelectorAll("button")
        .forEach((other) =>
          other.setAttribute("aria-pressed", String(other === button))
        );
      change(value);
    };
    group.append(button);
  }
  return group;
}

const wearName = (wear: number) =>
  WEARS.find(([limit]) => wear < limit)?.[1] ?? "";

function repaint() {
  model?.update({ ...look, attributes: { ...look.attributes } }).catch(fail);
  drawTitle();
}

function fail(error: unknown) {
  console.error(error);
  status.textContent = `Não deu para mostrar: ${error instanceof Error ? error.message : error}`;
  document.body.dataset.state = "error";
}

function drawTitle() {
  if (!current) {
    return;
  }
  title.textContent = [
    version,
    current.name,
    current.phase && `(${current.phase})`
  ]
    .filter(Boolean)
    .join(" ");
}

/** Only the controls that change something in this item. */
function drawVariations() {
  const item = current;
  if (!item || !model) {
    return;
  }
  const nodes: HTMLElement[] = [];
  const phases = phasesOf(items, item);
  if (phases.length > 1) {
    nodes.push(
      choices(
        "Fase",
        phases.map(({ id, phase }): [number, string] => [id, phase ?? ""]),
        item.id,
        (id) => choose(id, true)
      )
    );
  }
  if (item.category === "pet") {
    nodes.push(
      choices(
        "Raça",
        items
          .filter(({ category }) => category === "pet")
          .map(({ id, finish }): [number, string] => [id, finish]),
        item.id,
        (id) => choose(id)
      )
    );
  }
  if (item.wear) {
    const [min, max] = item.wear;
    if (max > min) {
      nodes.push(
        slider(
          "Desgaste",
          { max, min, step: 0.001, value: look.wear },
          (wear) => `${wear.toFixed(3)}, ${wearName(wear)}`,
          (wear) => {
            look.wear = wear;
            repaint();
          }
        )
      );
    }
    nodes.push(
      slider(
        "Padrão",
        { max: MAX_SEED, min: 0, step: 1, value: look.seed },
        String,
        (seed) => {
          look.seed = seed;
          repaint();
        }
      )
    );
  }
  if (item.statTrak || item.souvenir) {
    const options: [typeof version, string][] = [["", "Normal"]];
    if (item.statTrak) {
      options.push(["StatTrak™", "StatTrak™"]);
    }
    if (item.souvenir) {
      options.push(["Souvenir", "Souvenir"]);
    }
    nodes.push(
      choices("Versão", options, version, (value) => {
        version = value;
        look.kills = value === "StatTrak™" ? kills : undefined;
        repaint();
        drawVariations();
      })
    );
  }
  if (version === "StatTrak™") {
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = String(MAX_COUNT);
    input.value = String(kills);
    input.oninput = () => {
      kills = Math.min(
        MAX_COUNT,
        Math.max(0, Math.floor(input.valueAsNumber || 0))
      );
      look.kills = kills;
      repaint();
    };
    nodes.push(field("Mortes no contador", input));
  }
  if (model.styleCount > 1) {
    nodes.push(
      choices(
        "Cor",
        Array.from({ length: model.styleCount }, (_, i): [number, string] => [
          i + 1,
          String(i + 1)
        ]),
        model.style,
        (style) => {
          look.style = style;
          void model?.update({ ...look }).then(drawVariations, fail);
        }
      )
    );
  }
  for (const { name, trait: label = name, steps } of model.petAttributes) {
    const value = (look.attributes[name] ??= 0.5);
    nodes.push(
      slider(
        label,
        steps
          ? {
              max: steps - 1,
              min: 0,
              step: 1,
              value: Math.floor(value * steps)
            }
          : { max: 1, min: 0, step: 0.01, value },
        (shown) =>
          steps ? `${shown + 1} de ${steps}` : `${Math.round(shown * 100)}%`,
        (chosen) => {
          look.attributes[name] = steps ? (chosen + 0.01) / steps : chosen;
          repaint();
        }
      )
    );
  }
  variations.replaceChildren(...nodes);
  variations.hidden = nodes.length === 0;
}

function report() {
  const files = (
    performance.getEntriesByType("resource") as PerformanceResourceTiming[]
  )
    .filter((entry) => /\/game\/(?!images)/.test(entry.name))
    .map((entry) => ({
      bytes: entry.encodedBodySize,
      path: new URL(entry.name).pathname.replace("/game", "")
    }));
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  const { calls, triangles } = stage.renderer.info.render;
  Object.assign(window, {
    report: {
      calls,
      files,
      fps: () => stage.fps,
      paint: model?.paintStyle,
      // For checking many items without reloading the page.
      show: open,
      total,
      triangles
    }
  });
  status.textContent = [
    model?.paintStyle && `Pintura: ${model.paintStyle}`,
    current?.pending && `Ainda por fazer: ${current.pending.join(", ")}`,
    `${(total / 1e6).toFixed(1)} MB em ${files.length} ficheiros`
  ]
    .filter(Boolean)
    .join("\n");
}

async function open(id: number, keepLook = false) {
  const item = items.find((other) => other.id === id);
  if (!item) {
    fail(new Error(`o item ${id} não está no catálogo`));
    return;
  }
  const mine = ++generation;
  const first = current === undefined;
  current = item;
  browser?.select(item);
  const [min, max] = item.wear ?? [0, 1];
  const wanted =
    first && query.has("wear")
      ? Number(query.get("wear"))
      : keepLook
        ? look.wear
        : min;
  look.wear = Math.min(max, Math.max(min, wanted));
  if (first) {
    look.seed = Number(query.get("seed") ?? 1);
    look.style = Number(query.get("style") ?? 0);
  } else if (!keepLook) {
    look.attributes = {};
    look.style = 0;
  }
  if (
    (version === "StatTrak™" && !item.statTrak) ||
    (version === "Souvenir" && !item.souvenir)
  ) {
    version = "";
  }
  if (first && query.has("kills") && item.statTrak) {
    version = "StatTrak™";
    kills = Number(query.get("kills"));
  }
  look.kills = version === "StatTrak™" ? kills : undefined;
  drawTitle();
  if (!first) {
    history.replaceState(null, "", `?item=${id}`);
  }
  document.body.dataset.state = "loading";
  status.textContent = "A carregar…";
  // They would change the item on its way out.
  variations.inert = true;
  performance.clearResourceTimings();
  const load = async () => {
    const response = await fetch(`/data/item?id=${id}`);
    const data: Item = await response.json();
    return ItemModel.load(
      data,
      stage,
      { ...look, attributes: { ...look.attributes } },
      small.checked
    );
  };
  const loaded = await load().catch((error) => {
    // A newer choice has its own state to show.
    if (mine === generation) {
      variations.inert = false;
      throw error;
    }
  });
  if (loaded === undefined) {
    return;
  }
  if (mine !== generation) {
    loaded.dispose();
    return;
  }
  stage.clear();
  model?.dispose();
  model = loaded;
  stage.show(loaded.root, {
    side: ["weapon", "melee", "glove"].includes(item.category),
    pitch: Number(query.get("pitch") ?? 0),
    yaw: Number(query.get("yaw") ?? (item.category === "melee" ? 180 : 0))
  });
  stage.animated = loaded.mixer !== undefined && !query.has("t");
  drawVariations();
  variations.inert = false;
  report();
  document.body.dataset.state = "ready";
}

const choose = (id: number, keepLook = false) => {
  open(id, keepLook).catch(fail);
};

// Environment and floor, whatever the item.
const environment = (query.get("env") ?? "sky") as EnvironmentName;
const shadows = element<HTMLInputElement>("shadows");
const mirror = element<HTMLInputElement>("mirror");
if (query.has("mirror")) {
  mirror.checked = query.get("mirror") !== "0";
}
if (query.has("shadows")) {
  shadows.checked = query.get("shadows") !== "0";
}
const setFloor = () => stage.setFloor(shadows.checked, mirror.checked);
shadows.onchange = mirror.onchange = setFloor;
setFloor();
stage.setEnvironment(environment);
element("environments").append(
  choices("Ambiente", ENVIRONMENTS, environment, (name) =>
    stage.setEnvironment(name)
  )
);
small.onchange = () => current && choose(current.id, true);

let last = 0;
stage.renderer.setAnimationLoop((time: number) => {
  if (stage.animated) {
    model?.mixer?.update((time - last) / 1000);
  }
  last = time;
  stage.render(time);
});
const meter = element("fps");
setInterval(() => (meter.textContent = `${Math.round(stage.fps)} fps`), 1000);

loadCatalog()
  .then((catalog) => {
    items = catalog;
    browser = new Browser(items, choose);
    return open(Number(query.get("item") ?? 222));
  })
  .catch(fail);
