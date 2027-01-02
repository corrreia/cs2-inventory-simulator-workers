// One item in 3D: its model, real textures and paint. Changing wear, seed or
// a hen's look repaints it in place.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { Charm, type CharmLook } from "./charm";
import { fetchJson, files } from "./files";
import { paintGlove, type GloveResult } from "./glove";
import { readMarkup, type Markup } from "./markup";
import { NameTag } from "./name-tag";
import { paint, STYLES, type PaintResult } from "./paint";
import { Patches } from "./patches";
import { petAttributes, petMaterial, type PetAttribute } from "./pet";
import {
  proportionClips,
  seededAttributes,
  seededProportions
} from "./pet-seed";
import {
  readMaterial,
  runRecipe,
  type LoadJson,
  type Params,
  type Raw
} from "./recipe";
import type { Stage } from "./stage";
import { Counter } from "./stattrak";
import { addStickers, StickerSet, type WornSticker } from "./sticker";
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

export interface StickerLook {
  materialPath: string;
  /** Which of the weapon's places it starts from. */
  schema: number;
  /** From that place, over the weapon's sticker coordinates. */
  x: number;
  y: number;
  /** In degrees. */
  rotation: number;
  wear: number;
}

/** Everything about an item that changes without loading another model. */
export interface Look {
  wear: number;
  seed: number;
  /** Which of the hen's colours, counting from 1; 0 for its default. */
  style: number;
  attributes: Record<string, number>;
  /** A pet's pattern, which picks the attributes that aren't given. */
  pattern?: number;
  /** How grown a pet is. */
  level?: number;
  /** Kills on the StatTrak counter, when it has one. */
  kills?: number;
  /** The later ones go over the earlier ones. */
  stickers: StickerLook[];
  charm?: CharmLook;
  nameTag?: string;
  /** Each patch's material, by its place. */
  patches: Record<number, string>;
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
    // The environment shader numbers its layers.
    const path = source[name] ?? source[`${name}1`];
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

/** What of a weapon's is under the pointer, and where it was grabbed. */
export type Picked =
  { kind: "charm" } | { grab: THREE.Vector2; index: number; kind: "sticker" };

export class ItemModel {
  petAttributes: PetAttribute[] = [];
  styleCount = 0;
  /** The colour shown, once a default has been resolved. */
  style = 0;
  paintStyle: string | undefined;
  mixer: THREE.AnimationMixer | undefined;
  /** The meshes that show; anything hung on them comes separately. */
  meshes: THREE.Mesh[] = [];
  charm: Charm | undefined;
  stickers: StickerSet | undefined;
  patches: Patches | undefined;
  markup: Markup | undefined;
  /** Where a weapon's own coordinates are measured from. */
  space: THREE.Object3D | undefined;
  private middle = new THREE.Vector3();
  /** The weapon's points in that space. */
  private points = new Float32Array();
  private charmKey = "";
  private nameTag: NameTag | undefined;
  private counter: Promise<Counter | undefined> | undefined;
  private readonly cleanups: (() => void)[] = [];
  private repaint: Repaint = async () => {};
  /** The stickers as asked for, in the order they are drawn. */
  private worn: Look["stickers"] = [];
  /** Gives a pet the proportions of its seed. */
  private grow: (look: Look, mixer: THREE.AnimationMixer) => void = () => {};
  private queued: Look | undefined;
  private running: Promise<void> | undefined;

  private constructor(
    readonly item: Item,
    readonly root: THREE.Object3D,
    private readonly stage: Stage,
    private readonly textures: Textures,
    private readonly small: boolean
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
    const file =
      item.type === "patch"
        ? {
            animations: [],
            scene: await Patches.card(
              String(item.materialPath),
              textures,
              loadJson
            )
          }
        : await gltf.loadAsync(`${files.game}${path}`);
    const model = new ItemModel(item, file.scene, stage, textures, small);
    try {
      const meshes = (model.meshes = model.pickMeshes());
      const size = small ? 1024 : 2048;
      if (item.type === "pet") {
        await model.preparePet(meshes, file.animations);
      } else if (item.type === "glove") {
        await model.prepareGloves(meshes, size);
      } else if (item.type === "keychain") {
        await model.prepareCharm(look);
      } else if (item.type === "sticker") {
        await model.prepareSticker(meshes, look);
      } else if (!isAgent && item.type !== "patch") {
        await model.prepareWeapon(meshes, size);
      }
      await model.repaint(look);
      await model.pose(file.animations, look);
      await model.dress(look);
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
        await this.dress(next);
      }
    })().finally(() => (this.running = undefined));
    await this.running;
    await this.stage.compile(this.root);
  }

  dispose() {
    this.cleanups.forEach((clean) => clean());
    this.charm?.dispose();
    this.stickers?.dispose();
    this.nameTag?.dispose();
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

  /** Puts on, moves or takes off everything the item wears. */
  private async dress(look: Look) {
    await this.count(look);
    if (this.mixer) {
      this.grow(look, this.mixer);
      this.mixer.update(0);
    }
    if (this.item.type === "agent") {
      await this.sew(look);
    } else if (["melee", "weapon"].includes(this.item.type)) {
      await Promise.all([this.stick(look), this.hang(look), this.name(look)]);
    }
  }

  private async loadMarkup() {
    if (this.markup === undefined) {
      const { item, meshes, root } = this;
      this.markup = readMarkup(
        await loadJson(item.modelPath.replace(/\.glb$/, ".json")),
        this.bodyGroup === "body_legacy"
      );
      this.space = root.getObjectByName("weapon")?.parent ?? root;
      root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      const points: number[] = [];
      for (const mesh of meshes) {
        const { count } = mesh.geometry.getAttribute("position");
        for (let i = 0; i < count; i++) {
          mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
          box.expandByPoint(this.space.worldToLocal(point));
          points.push(...point);
        }
      }
      box.getCenter(this.middle);
      this.points = Float32Array.from(points);
    }
    return this.markup;
  }

  private async stick({ stickers }: Look) {
    if (stickers.length === 0 && this.stickers === undefined) {
      return;
    }
    const markup = await this.loadMarkup();
    const last = markup.stickers.length - 1;
    if (last < 0) {
      return;
    }
    const worn = stickers.map((sticker): WornSticker => {
      const place = markup.stickers[Math.min(sticker.schema, last)];
      return {
        materialPath: sticker.materialPath,
        offset: [place.offset[0] + sticker.x, place.offset[1] + sticker.y],
        rotation: place.rotation + sticker.rotation / 360,
        scale: place.scale,
        wear: sticker.wear
      };
    });
    this.worn = stickers;
    const isFirst = this.stickers === undefined;
    this.stickers ??= new StickerSet(
      this.stage.renderer,
      this.textures,
      loadJson,
      this.small
    );
    await this.stickers.set(worn);
    const set = this.stickers;
    const dressed = new Set<THREE.Material>();
    for (const mesh of this.meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const isGap = /sticker_gaps/.test(material.name);
      if (isGap) {
        mesh.visible = stickers.length > 0;
      }
      if (!isFirst || dressed.has(material)) {
        continue;
      }
      dressed.add(material);
      const { g_tStickerWepInputs: mask } = await loadMaterial(material.name);
      if (typeof mask === "string" && mesh.geometry.getAttribute("uv1")) {
        addStickers(material, set, {
          isGap,
          mask: await this.textures.load(mask, false)
        });
      }
    }
  }

  private async hang({ charm: look }: Look) {
    const key = look
      ? [look.modelPath, look.materialPath, look.sticker?.materialPath].join()
      : "";
    if (key !== this.charmKey) {
      const { small, stage, textures } = this;
      const next = look
        ? await Charm.load(gltf, look, {
            lightDirection: stage.lightDirection,
            loadJson,
            renderer: stage.renderer,
            small,
            textures
          })
        : undefined;
      this.charm?.dispose();
      this.charm = next;
      this.charmKey = key;
      if (next) {
        await this.loadMarkup();
        next.attach(this.space ?? this.root);
      }
    } else if (look) {
      await this.charm?.repaint(look.seed);
    }
    if (look) {
      const { x, y, z } = look.position ?? {};
      this.moveCharm(
        x === undefined || y === undefined || z === undefined
          ? undefined
          : new THREE.Vector3(x, y, z)
      );
    }
  }

  /** Hangs the charm near a point of the weapon; returns where it ended. */
  /** Outlines one sticker. */
  highlight(index: number | undefined) {
    if (this.stickers) {
      this.stickers.uniforms.uStickerActive.value = index ?? -1;
      this.stage.refresh();
    }
  }

  /** Where the game hangs a charm by default, and everywhere else it could. */
  get charmPlaces() {
    const { markup } = this;
    return {
      home: markup?.charmHome,
      others: (markup?.charmSurfaces ?? []).map((corners) =>
        corners
          .reduce((sum, corner) => sum.add(corner), new THREE.Vector3())
          .divideScalar(corners.length)
      )
    };
  }

  pick(raycaster: THREE.Raycaster): Picked | undefined {
    const surface = this.hit(raycaster);
    const [charm] = this.charm
      ? raycaster.intersectObject(this.charm.root, true)
      : [];
    if (charm && (!surface || charm.distance < surface.distance)) {
      return { kind: "charm" };
    }
    const index = surface?.uv1 && this.stickers?.at(surface.uv1);
    const place = index === undefined ? undefined : this.worn[index];
    return surface?.uv1 && index !== undefined && place
      ? {
          grab: surface.uv1.clone().sub(new THREE.Vector2(place.x, place.y)),
          index,
          kind: "sticker"
        }
      : undefined;
  }

  dragSticker(
    raycaster: THREE.Raycaster,
    { grab }: Extract<Picked, { kind: "sticker" }>
  ): THREE.Vector2 | undefined {
    return this.hit(raycaster)?.uv1?.clone().sub(grab);
  }

  dragCharm(raycaster: THREE.Raycaster): THREE.Vector3 | undefined {
    const point = this.hit(raycaster)?.point;
    return point && this.moveCharm(this.space?.worldToLocal(point.clone()));
  }

  /** Where an agent's patch goes, and which way that faces. */
  async locatePatch(slot: number) {
    this.patches ??= Patches.prepare(
      this.meshes,
      await loadJson(this.item.modelPath.replace(/\.glb$/, ".json"))
    );
    return this.patches?.locate(slot);
  }

  private hit(raycaster: THREE.Raycaster) {
    return raycaster
      .intersectObjects(this.meshes, false)
      .find(({ object }) => object.visible);
  }

  moveCharm(point?: THREE.Vector3) {
    return (
      this.markup &&
      this.charm?.place(this.markup, this.middle, this.points, point)
    );
  }

  private async name({ nameTag }: Look) {
    if (nameTag !== undefined && this.nameTag === undefined) {
      const { nameTag: mount } = await this.loadMarkup();
      this.nameTag = mount && (await NameTag.attach(gltf, this.root, mount));
    }
    this.nameTag?.set(nameTag);
  }

  private async sew({ patches }: Look) {
    if (Object.keys(patches).length > 0) {
      this.patches ??= Patches.prepare(
        this.meshes,
        await loadJson(this.item.modelPath.replace(/\.glb$/, ".json"))
      );
    }
    await this.patches?.set(patches, this.textures, loadJson);
  }

  /** A charm on its own. */
  private async prepareCharm(look: Look) {
    const { root, small, stage, textures } = this;
    if (look.charm === undefined) {
      return;
    }
    const charm = await Charm.dress(root, look.charm, {
      lightDirection: stage.lightDirection,
      loadJson,
      renderer: stage.renderer,
      small,
      textures
    });
    this.cleanups.push(() => charm.dispose());
    this.repaint = async ({ charm: next }) => charm.repaint(next?.seed ?? 0);
  }

  /** A sticker on its own, over the game's card for it. */
  private async prepareSticker(meshes: THREE.Mesh[], look: Look) {
    const { item, small, stage, textures } = this;
    const { materialPath } = item;
    if (materialPath === undefined) {
      return;
    }
    const set = new StickerSet(stage.renderer, textures, loadJson, small);
    this.cleanups.push(() => set.dispose());
    const wear = async (next: Look) =>
      set.set([
        {
          materialPath,
          offset: [0, 0],
          rotation: 0,
          scale: 1,
          wear: next.wear
        }
      ]);
    await wear(look);
    for (const mesh of meshes) {
      const material = new THREE.MeshStandardMaterial({
        name: "sticker",
        side: THREE.DoubleSide,
        transparent: true
      });
      (mesh.material as THREE.Material).dispose();
      mesh.material = material;
      addStickers(material, set, { isGap: true, mask: null });
    }
    this.repaint = wear;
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
    for (const mesh of meshes) {
      // It is only there to carry stickers across the gaps between parts.
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (/sticker_gaps/.test(material.name)) {
        mesh.visible = false;
        material.side = THREE.DoubleSide;
        material.transparent = false;
        material.alphaTest = 0;
        material.opacity = 1;
      }
    }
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

  private async preparePet(
    meshes: THREE.Mesh[],
    animations: THREE.AnimationClip[]
  ) {
    const { item, textures } = this;
    const data = await loadJson(item.modelPath.replace(/\.glb$/, ".json"));
    const styles: string[][] = data.pet?.styles ?? [];
    this.styleCount = Math.max(0, styles.length - 1);
    const own = meshes.map(
      (mesh) => `/materials/${(mesh.material as THREE.Material).name}.vmat.json`
    );
    let parts:
      | {
          max: THREE.AnimationAction;
          min: THREE.AnimationAction;
          name: string;
        }[]
      | undefined;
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
      const attributes = {
        ...seededAttributes(data, look.pattern),
        ...look.attributes
      };
      painted.forEach((material) => material.update(attributes));
    };
    this.grow = (look, mixer) => {
      parts ??= proportionClips(data, this.root, animations).map(
        ({ max, min, name }) => ({
          max: mixer.clipAction(max),
          min: mixer.clipAction(min),
          name
        })
      );
      const values = seededProportions(data, look.pattern, look.level);
      for (const { max, min, name } of parts) {
        const value = values[name];
        max.setEffectiveWeight(value ?? 0).play();
        min.setEffectiveWeight(value === undefined ? 0 : 1 - value).play();
      }
    };
  }

  private async pose(animations: THREE.AnimationClip[], look: Look) {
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
    this.grow(look, this.mixer);
    this.mixer.clipAction(clip).play();
    this.mixer.update(0);
    if (clip.duration === 0 || item.type === "glove") {
      this.mixer = undefined;
    }
  }
}
