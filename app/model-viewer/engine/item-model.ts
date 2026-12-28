// One item in 3D: its model, real textures and paint. Changing wear, seed or
// a hen's look repaints it in place.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { fetchJson, files } from "./files";
import { paintGlove, type GloveResult } from "./glove";
import { paint, STYLES, type PaintResult } from "./paint";
import { petAttributes, petMaterial, type PetAttribute } from "./pet";
import {
  readMaterial,
  runRecipe,
  type LoadJson,
  type Params,
  type Raw
} from "./recipe";
import type { Stage } from "./stage";
import { Counter } from "./stattrak";
import { Textures } from "./textures";
import { applyWeaponEffects } from "./weapon-effects";

// The clips the published site asks its viewer for, plus the pets' idle.
const POSES = {
  agentCt: "/animations/ui_anims.inventory_pose.ct.cu_ct_pose05_e4909fb2.json",
  agentT: "/animations/ui_anims.inventory_pose.t.cu_t_pose04_30039938.json",
  egg: "/animations/egg.chick_egg_idle_phase02_cbcba4c1.json",
  hen: "/animations/chicken.world.chick_idle01_001f31b5.json"
};

export interface Item {
  id: number;
  type: string;
  isTerrorist?: boolean;
  modelPath: string;
  materialPath?: string;
  isLegacyModel?: boolean;
  meshMaterials?: Record<string, string[]>;
}

/** Everything about an item that changes without loading another model. */
export interface Look {
  wear: number;
  seed: number;
  /** Which of the hen's colours, counting from 1; 0 for its default. */
  style: number;
  attributes: Record<string, number>;
  /** Kills on the StatTrak counter, when it has one. */
  kills?: number;
}

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<Raw>>();
export const loadJson: LoadJson = (path) => {
  const cached =
    cache.get(path) ??
    fetchJson(`${files.game}${path}`).catch((error) => {
      cache.delete(path);
      throw error;
    });
  cache.set(path, cached);
  return cached;
};
const loadMaterial = async (name: string) =>
  readMaterial(await loadJson(`/materials/${name}.vmat.json`));

/**
 * Weapon and pet GLBs only embed 4x4 placeholders: their real textures are the
 * ones their material names. Agents are the exception and embed their own.
 */
async function applyBaseTextures(
  material: THREE.MeshStandardMaterial,
  textures: Textures
) {
  const source = await loadMaterial(material.name);
  const load = (name: string, srgb: boolean) => {
    const path = source[name];
    return typeof path === "string" ? textures.load(path, srgb) : null;
  };
  const [color, normal, ao, surface] = await Promise.all([
    load("g_tColor", true),
    load("g_tNormal", false),
    load("g_tAmbientOcclusion", false),
    load("g_tMetalness", false)
  ]);
  material.map = color;
  material.normalMap = normal;
  material.aoMap = ao;
  material.roughnessMap = material.metalnessMap = surface;
  material.needsUpdate = true;
  if (!surface) {
    return;
  }
  // Valve packs R roughness, G metalness; three.js reads G and B.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = roughness * texture2D(roughnessMap, vRoughnessMapUv).r;"
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = metalness * texture2D(metalnessMap, vMetalnessMapUv).g;"
      );
  };
  material.customProgramCacheKey = () => "valve-surface";
}

type Repaint = (look: Look) => Promise<void>;

export class ItemModel {
  petAttributes: PetAttribute[] = [];
  styleCount = 0;
  /** The colour shown, once a default has been resolved. */
  style = 0;
  paintStyle: string | undefined;
  mixer: THREE.AnimationMixer | undefined;
  private counter: Promise<Counter | undefined> | undefined;
  private readonly cleanups: (() => void)[] = [];
  private repaint: Repaint = async () => {};
  private queued: Look | undefined;
  private running: Promise<void> | undefined;

  private constructor(
    readonly item: Item,
    readonly root: THREE.Object3D,
    private readonly stage: Stage,
    private readonly textures: Textures
  ) {}

  static async load(
    item: Item,
    stage: Stage,
    look: Look,
    small: boolean
  ): Promise<ItemModel> {
    const textures = new Textures(small, stage.anisotropy);
    const isAgent = item.type === "agent";
    const path =
      small && isAgent
        ? item.modelPath.replace("/models/", "/models/512/")
        : item.modelPath;
    const file = await gltf.loadAsync(`${files.game}${path}`);
    const model = new ItemModel(item, file.scene, stage, textures);
    try {
      const meshes = model.pickMeshes();
      const size = small ? 1024 : 2048;
      if (item.type === "pet") {
        await model.preparePet(meshes);
      } else if (item.type === "glove") {
        await model.prepareGloves(meshes, size);
      } else if (!isAgent) {
        await model.prepareWeapon(meshes, size);
      }
      await model.repaint(look);
      await model.count(look);
      await model.pose(file.animations);
    } catch (error) {
      model.dispose();
      throw error;
    }
    return model;
  }

  /** Repaints with the latest look asked for, skipping the ones in between. */
  async update(look: Look) {
    this.queued = look;
    this.running ??= (async () => {
      while (this.queued) {
        const next = this.queued;
        this.queued = undefined;
        await this.repaint(next);
        await this.count(next);
      }
    })().finally(() => (this.running = undefined));
    await this.running;
    this.stage.refresh();
  }

  dispose() {
    this.cleanups.forEach((clean) => clean());
    void this.textures.dispose();
    this.root.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        [child.material]
          .flat()
          .forEach((material: THREE.MeshStandardMaterial) => {
            // Agents bring their textures inside the file.
            for (const value of Object.values(material)) {
              if (value instanceof THREE.Texture) {
                value.dispose();
              }
            }
            material.dispose();
          });
      }
    });
  }

  private async count({ kills }: Look) {
    const { item, root } = this;
    if (kills !== undefined) {
      this.counter ??= Counter.attach(
        gltf,
        root,
        item.modelPath,
        item.type === "melee",
        this.bodyGroup === "body_legacy"
      ).catch((error) => {
        // The next one tries again.
        this.counter = undefined;
        throw error;
      });
    }
    const counter = await this.counter;
    if (counter) {
      counter.visible = kills !== undefined;
      counter.set(kills ?? 0);
    }
  }

  private get bodyGroup() {
    const { item } = this;
    const groups = item.meshMaterials ?? {};
    if (item.type === "glove") {
      return "worldmodel";
    }
    return "body_legacy" in groups &&
      (item.isLegacyModel || !("body_hd" in groups))
      ? "body_legacy"
      : "body_hd";
  }

  private pickMeshes(): THREE.Mesh[] {
    const { item, bodyGroup } = this;
    const groups = item.meshMaterials ?? {};
    const meshes: THREE.Mesh[] = [];
    this.root.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) {
        return;
      }
      child.frustumCulled = false;
      const name = `${child.name} ${child.parent?.name}`;
      const material = (child.material as THREE.Material).name;
      const hidden =
        item.type === "agent"
          ? /defusekit|firstperson/.test(name)
          : (bodyGroup in groups && !name.includes(bodyGroup)) ||
            // The published site shows gloves without the arm inside.
            (item.type === "glove" && /bare_arm/.test(material)) ||
            // Loose cartridges that only show while reloading.
            /shell|ammo_loose/.test(material);
      child.visible = !hidden;
      if (!hidden) {
        meshes.push(child);
      }
    });
    return meshes;
  }

  private async prepareWeapon(meshes: THREE.Mesh[], size: number) {
    const { item, textures, stage } = this;
    const materials = [
      ...new Set(
        meshes.map((mesh) => mesh.material as THREE.MeshStandardMaterial)
      )
    ];
    await Promise.all(
      materials.map((material) => applyBaseTextures(material, textures))
    );
    const { materialPath } = item;
    if (!materialPath) {
      return;
    }
    const results = new Map<string, PaintResult>();
    this.cleanups.push(() => results.forEach((result) => result.dispose()));
    const targets: [string, Params][] = [];
    for (const name of new Set(materials.map((material) => material.name))) {
      const target = await loadMaterial(name);
      if (
        !/sticker_gaps/.test(name) &&
        typeof target.composite_inputs === "string"
      ) {
        targets.push([name, target]);
      }
    }
    this.repaint = async (look) => {
      for (const [name, target] of targets) {
        const recipe = await runRecipe(materialPath, target, look, loadJson);
        const known = results.get(name);
        const result = await paint(
          stage.renderer,
          textures,
          recipe,
          size,
          known
        );
        results.set(name, result);
        this.paintStyle = STYLES[Number(recipe.color.F_PAINT_STYLE ?? 0)];
        const load = async (parameter: string) => {
          const path = recipe.material[parameter];
          return typeof path === "string" && path !== target[parameter]
            ? textures.load(path, false)
            : undefined;
        };
        const [normal, ao] = await Promise.all([
          load("g_tNormal"),
          load("g_tAmbientOcclusion")
        ]);
        for (const material of materials) {
          if (material.name !== name) {
            continue;
          }
          await applyWeaponEffects(
            material,
            recipe.material,
            textures,
            stage.lightDirection
          );
          if (known) {
            continue;
          }
          material.map = result.color;
          material.color.set(0xffffff);
          material.roughnessMap = material.metalnessMap = result.surface;
          material.roughness = material.metalness = 1;
          material.normalMap = normal ?? material.normalMap;
          material.aoMap = ao ?? material.aoMap;
          material.needsUpdate = true;
        }
      }
    };
  }

  /** Each hand has its own material, and rolls and mirrors its own pattern. */
  private async prepareGloves(meshes: THREE.Mesh[], size: number) {
    const { item, textures, stage } = this;
    const { materialPath } = item;
    if (!materialPath) {
      for (const mesh of meshes) {
        await applyBaseTextures(
          mesh.material as THREE.MeshStandardMaterial,
          textures
        );
      }
      return;
    }
    const results = new Map<THREE.Mesh, GloveResult>();
    this.cleanups.push(() => results.forEach((result) => result.dispose()));
    const targets = await Promise.all(
      meshes.map((mesh) => loadMaterial((mesh.material as THREE.Material).name))
    );
    this.repaint = async (look) => {
      for (const [index, mesh] of meshes.entries()) {
        const recipe = await runRecipe(
          materialPath,
          targets[index],
          look,
          loadJson
        );
        const uv = mesh.geometry.getAttribute("uv");
        const result = await paintGlove(
          stage.renderer,
          textures,
          recipe,
          uv.getX(mesh.geometry.index?.getX(0) ?? 0) < 0,
          size,
          results.get(mesh)
        );
        results.set(mesh, result);
        mesh.material = result.material;
      }
      this.paintStyle = "gloves";
    };
  }

  private async preparePet(meshes: THREE.Mesh[]) {
    const { item, textures } = this;
    const data = await loadJson(item.modelPath.replace(/\.glb$/, ".json"));
    const styles: string[][] = data.pet?.styles ?? [];
    this.styleCount = Math.max(0, styles.length - 1);
    const own = meshes.map(
      (mesh) => `/materials/${(mesh.material as THREE.Material).name}.vmat.json`
    );
    let shown = -1;
    let painted: { update(values: Record<string, number>): void }[] = [];
    this.repaint = async (look) => {
      // Style 0 repeats the material of one of the others.
      const style =
        look.style ||
        Math.max(
          0,
          styles.findIndex((paths, i) => i > 0 && paths[0] === styles[0][0])
        );
      this.style = style;
      if (style !== shown) {
        const paths = styles[style] ?? own;
        const raws = await Promise.all(
          meshes.map((_, i) => loadJson(paths[i] ?? paths[0]))
        );
        const made = await Promise.all(
          raws.map((raw) => petMaterial(raw, readMaterial(raw), textures))
        );
        meshes.forEach((mesh, i) => {
          (mesh.material as THREE.Material).dispose();
          mesh.material = made[i].material;
        });
        painted = made;
        shown = style;
        this.petAttributes = petAttributes(raws);
      }
      painted.forEach((material) => material.update(look.attributes));
    };
  }

  private async pose(animations: THREE.AnimationClip[]) {
    const { item, root } = this;
    let clip: THREE.AnimationClip | undefined;
    if (item.type === "glove") {
      clip = animations.find(({ name }) => name === "icon_pose");
    } else if (item.type === "agent" || item.type === "pet") {
      const pose =
        item.type === "agent"
          ? item.isTerrorist
            ? POSES.agentT
            : POSES.agentCt
          : /egg/.test(item.modelPath)
            ? POSES.egg
            : POSES.hen;
      clip = THREE.AnimationClip.parse((await loadJson(pose)) as never);
    }
    if (!clip) {
      return;
    }
    clip.tracks = clip.tracks.filter((track) =>
      root.getObjectByName(track.name.split(".")[0])
    );
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.clipAction(clip).play();
    this.mixer.update(0);
    if (clip.duration === 0 || item.type === "glove") {
      this.mixer = undefined;
    }
  }
}
