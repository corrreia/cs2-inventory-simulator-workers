// Charms: their materials, which follow the pattern, and where one hangs on a
// weapon. The order of the material's steps and the placement are adapted from
// ChainSkins/cs2-3d-viewer (src/lib/materials/charm.ts and
// src/lib/viewer/weapon-attachments.ts), MIT License, Copyright (c) 2026
// ChainSkins. See ORIGEM-DAS-FORMULAS.md and LICENSE-cs2-3d-viewer.txt.
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { evaluate, type Operand } from "./expression";
import { files } from "./files";
import type { Markup } from "./markup";
import { ADJUSTED, dynamicParams } from "./pet";
import { readMaterial, type LoadJson, type Params, type Raw } from "./recipe";
import { printLabel } from "./slab-label";
import { addStickers, StickerSet } from "./sticker";
import type { Textures } from "./textures";
import { applyWeaponEffects } from "./weapon-effects";

export const MAX_PATTERN = 100000;
/** In inches. */
const SLICE = 0.1;
const MAX_LEAN = 0.7;
const RING = 0.35;

export interface CharmLook {
  modelPath: string;
  /** Charms that share a model bring their own material for its body. */
  materialPath?: string;
  seed: number;
  /** From the weapon's own origin; undefined for its usual place. */
  position?: { x: number; y: number; z: number };
  /** What a slab holds. */
  sticker?: { color: string; id: number; materialPath: string; name: string };
}

export interface CharmContext {
  lightDirection: THREE.Vector3;
  loadJson: LoadJson;
  renderer: THREE.WebGLRenderer;
  small: boolean;
  textures: Textures;
}

interface CharmMaterial {
  /** Whether a sticker goes on it. */
  holdsSticker: boolean;
  material: THREE.MeshStandardMaterial;
  repaint(seed: number): Promise<void>;
}

/** What the game measures as the weapon moves, for one that is still. */
const AT_REST: Record<string, Operand> = {
  bone_upvector: [0, 0, 1],
  ent_weapon_shake: [0, 0, 0]
};

const GLSL = `
${ADJUSTED}
uniform vec3 uTint;
uniform vec4 uAdjust, uSurface, uDetailPlace, uDetailMix;
uniform vec2 uMetal;
uniform sampler2D uTintMask, uDetail;
float tintMask = 1.0;`;

const COLOR = `
{
  vec3 c = mix(diffuseColor.rgb, diffuseColor.rgb * uTint, tintMask);
  if (uDetailMix.y > 0.0) {
    float turnC = cos(uDetailMix.x), turnS = sin(uDetailMix.x);
    vec2 at = mat2(turnC, turnS, -turnS, turnC) * (vMapUv - 0.5) + 0.5;
    vec3 detail = texture2D(uDetail, at * uDetailPlace.xy + uDetailPlace.zw).rgb;
    float amount = uDetailMix.y * (uDetailMix.w > 0.5 ? tintMask : 1.0);
    c = mix(c, uDetailMix.z > 0.5 ? detail : c * detail, amount);
  }
  diffuseColor.rgb = mix(c, adjusted(c, uAdjust), tintMask);
}`;

/** Paint seen through glass: it reaches a level above the liquid's bone. */
const LIQUID_GLSL = `
uniform sampler2D uLiquidMask;
uniform vec3 uLiquidColor, uLiquidHeights;
uniform vec4 uLiquid, uLiquidGlass;
varying float vHeight;`;
const LIQUID = `
{
  float level = uLiquid.x;
  float height = mix(mix(uLiquidHeights.x, uLiquidHeights.y, clamp(level * 2.0, 0.0, 1.0)),
    uLiquidHeights.z, clamp(level * 2.0 - 1.0, 0.0, 1.0));
  float vessel = clamp((texture2D(uLiquidMask, vMapUv).r - uLiquidGlass.z) / (uLiquidGlass.w + 0.001), 0.0, 1.0);
  float filled = 1.0 - clamp((vHeight - height) * uLiquid.w * vessel * 0.25, 0.0, 1.0);
  float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
  float rim = clamp(2.0 * (1.0 - facing - uLiquidGlass.x), 0.0, 1.0);
  vec3 liquid = adjusted(uLiquidColor, vec4(uLiquid.z, 1.0, 1.0, uLiquid.y));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.2), rim * vessel) * mix(vec3(1.0), liquid, filled * vessel);
  diffuseColor.rgb += liquid * uLiquid.y * pow(facing, 3.0) * filled * vessel * uLiquidGlass.y;
}`;

async function charmMaterial(
  raw: Raw,
  textures: Textures,
  lightDirection: THREE.Vector3,
  /** The colour of a slab's sticker, by its rarity. */
  rarityColor: string | undefined
): Promise<CharmMaterial> {
  const source = readMaterial(raw);
  const on = (name: string) => Number(source[name] ?? 0) !== 0;
  const isLiquid = /simple_liquid/.test(String(raw.m_shaderName));
  const load = (names: string[], srgb: boolean) => {
    const path = names.map((name) => source[name]).find(Boolean);
    return typeof path === "string" ? textures.load(path, srgb) : null;
  };
  const [color, normal, ao, surface, tintMask, detail, liquidMask] =
    await Promise.all([
      load(["g_tColor", "g_tColorA"], true),
      load(["g_tNormal", "g_tNormalA"], false),
      load(["g_tAmbientOcclusion"], false),
      isLiquid ? null : load(["g_tMetalness"], false),
      on("F_TINT_MASK") ? load(["g_tTintMask"], false) : null,
      on("F_DETAIL_TEXTURE") ? load(["g_tDetail"], true) : null,
      isLiquid ? load(["g_tLiquidMask"], false) : null
    ]);
  const material = new THREE.MeshStandardMaterial({
    aoMap: ao,
    map: color,
    metalness: surface ? 1 : 0,
    metalnessMap: surface,
    name: String(raw.m_materialName ?? ""),
    normalMap: normal,
    roughness: isLiquid ? 0.3 : surface ? 1 : 0.5,
    roughnessMap: surface
  });
  const uniforms = {
    uAdjust: { value: new THREE.Vector4(0, 1, 1, 1) },
    uDetail: { value: detail },
    uDetailMix: { value: new THREE.Vector4() },
    uDetailPlace: { value: new THREE.Vector4(1, 1, 0, 0) },
    uLiquid: { value: new THREE.Vector4() },
    uLiquidColor: { value: new THREE.Color() },
    uLiquidGlass: { value: new THREE.Vector4() },
    uLiquidHeights: { value: new THREE.Vector3() },
    uLiquidMask: { value: liquidMask },
    uMetal: { value: new THREE.Vector2(0, 1) },
    uSurface: { value: new THREE.Vector4(1, 1, 0, 0) },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uTintMask: { value: tintMask }
  };
  material.customProgramCacheKey = () =>
    ["charm", tintMask !== null, isLiquid, surface !== null].join();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (isLiquid) {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying float vHeight;"
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvHeight = position.z;"
        );
    }
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${GLSL}${isLiquid ? LIQUID_GLSL : ""}`
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
${tintMask ? "tintMask = texture2D(uTintMask, vMapUv).r;" : ""}
${COLOR}
${isLiquid ? LIQUID : ""}`
      );
    if (surface) {
      // Valve packs R roughness, G metalness; three.js reads G and B.
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `float adjustedHere = uSurface.z > 0.5 ? tintMask : 1.0;
float roughnessFactor = clamp(((texture2D(roughnessMap, vRoughnessMapUv).r - 0.5)
  * mix(1.0, uSurface.y, adjustedHere) + 0.5) * mix(1.0, uSurface.x, adjustedHere), 0.0, 1.0);`
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "float metalnessFactor = mix(uMetal.x, uMetal.y, texture2D(metalnessMap, vMetalnessMapUv).g);"
        );
    }
  };

  const expressions = dynamicParams(raw);
  const measures: Record<string, Operand | undefined> = {
    ...AT_REST,
    sticker_rarity_color:
      rarityColor === undefined
        ? undefined
        : new THREE.Color(rarityColor).toArray()
  };
  return {
    holdsSticker: on("F_STICKERS"),
    material,
    async repaint(seed) {
      const pattern = THREE.MathUtils.clamp(seed / MAX_PATTERN, 0, 1);
      const params: Params = { ...source };
      for (const [name, expression] of Object.entries(expressions)) {
        // "$bone_upvector$joint2" names a bone after the measure.
        params[name] = evaluate(
          expression.replace(/(bone_upvector)\w+/g, "$1"),
          (parameter) =>
            // Undefined is for the expression to ask about, with exists().
            (parameter === "KeychainSeed"
              ? pattern
              : measures[parameter]) as Operand,
          () => 0
        );
      }
      const numbers = (name: string, fallback: number[]) => {
        const value = params[name];
        return value === undefined ? fallback : [value].flat().map(Number);
      };
      const read = (name: string, fallback: number) =>
        numbers(name, [fallback])[0];
      const radians = (name: string) => THREE.MathUtils.degToRad(read(name, 0));
      const [red, green, blue] = numbers("g_vColorTint", [1, 1, 1]);
      uniforms.uTint.value.set(red, green, blue);
      if (on("F_ENABLE_ADJUSTMENTS")) {
        uniforms.uAdjust.value.set(
          radians("g_fHueShift"),
          read("g_fSaturation", 1),
          read("g_fContrast", 1),
          read("g_fBrightness", 1)
        );
        uniforms.uSurface.value.set(
          read("g_fTextureRoughnessBrightness", 1),
          read("g_fTextureRoughnessContrast", 1),
          read("g_bMaskRoughnessAdjustmentsByTintMask", 0),
          0
        );
      }
      const [least, most = 1] = numbers("g_vMetalnessRemapRange", [0, 1]);
      uniforms.uMetal.value.set(least, most);
      if (detail) {
        const [sx, sy = sx] = numbers("g_vDetailTexCoordScale", [1]);
        const [ox, oy = ox] = numbers("g_vDetailTexCoordOffset", [0]);
        uniforms.uDetailPlace.value.set(sx, sy, ox, oy);
        uniforms.uDetailMix.value.set(
          radians("g_flDetailTexCoordRotation"),
          read("g_fDetailBlendFactor", 1),
          read("g_nDetailBlendMode", 0),
          read("g_bMaskDetailTextureByTintMask", 0)
        );
      }
      if (isLiquid) {
        const [r, g, b] = numbers("g_vLiquidColor", [0.5, 0.5, 0.5]);
        uniforms.uLiquidColor.value.setRGB(r, g, b, THREE.SRGBColorSpace);
        const heights = numbers("g_vLiquidLevelUpwardsMinMidMax", [-1, 0, 1]);
        uniforms.uLiquidHeights.value
          .fromArray(heights)
          .addScalar(Number(material.userData.surface ?? 0));
        uniforms.uLiquid.value.set(
          read("g_flLiquidLevelHeight", 0.5),
          read("g_flLiquidBrightness", 1),
          radians("g_flLiquidColorHueShift"),
          read("g_flLiquidSharpness", 100)
        );
        uniforms.uLiquidGlass.value.set(
          read("g_flFresnelGlassThickness", 0.2),
          read("g_flLiquidInnerGlow", 0),
          read("g_flMaskMinimum", 0),
          read("g_flMaskMaximum", 1)
        );
      }
      if (surface) {
        await applyWeaponEffects(
          material,
          params,
          textures,
          lightDirection,
          on("F_ENABLE_SFX_MASK") ? "b" : "none"
        );
      }
    }
  };
}

export class Charm {
  private readonly holder = new THREE.Group();
  private readonly ring = new THREE.Box3();
  /** How far back its body reaches at each depth, in steps of SLICE. */
  private readonly back: number[] = [];
  private readonly body = new THREE.Box3();
  private stickers: StickerSet | undefined;

  private constructor(
    readonly look: CharmLook,
    /** The model in the game's own axes and inches. */
    readonly root: THREE.Object3D,
    private readonly materials: CharmMaterial[],
    private readonly textures: Textures
  ) {}

  static async load(
    gltf: GLTFLoader,
    look: CharmLook,
    context: CharmContext
  ): Promise<Charm> {
    const file = await gltf.loadAsync(`${files.game}${look.modelPath}`);
    return Charm.dress(file.scene, look, context);
  }

  /** Puts the real materials on a charm's model. */
  static async dress(
    scene: THREE.Object3D,
    look: CharmLook,
    { lightDirection, loadJson, renderer, small, textures }: CharmContext
  ): Promise<Charm> {
    const meshes: THREE.Mesh[] = [];
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.frustumCulled = false;
        meshes.push(child);
      }
    });
    const isChain = meshes.map((mesh) =>
      /chain/i.test(`${mesh.name} ${(mesh.material as THREE.Material).name}`)
    );
    const liquid = scene.getObjectByName("liquid_surface");
    const made = new Map<string, Promise<CharmMaterial>>();
    const materials = await Promise.all(
      meshes.map((mesh) => {
        const { name } = mesh.material as THREE.Material;
        const path =
          look.materialPath !== undefined && !/chain/i.test(name)
            ? look.materialPath
            : `/materials/${name}.vmat.json`;
        const known =
          made.get(path) ??
          loadJson(path).then((raw) =>
            charmMaterial(raw, textures, lightDirection, look.sticker?.color)
          );
        made.set(path, known);
        return known;
      })
    );
    meshes.forEach((mesh, i) => {
      (mesh.material as THREE.Material).dispose();
      mesh.material = materials[i].material;
      if (liquid) {
        materials[i].material.userData.surface = liquid.position.z;
      }
    });
    const charm = new Charm(look, scene, [...new Set(materials)], textures);
    await charm.repaint(look.seed);
    if (look.sticker) {
      await charm.hold(look.sticker, renderer, loadJson, small);
    }
    const chains = meshes.filter((_, i) => isChain[i]);
    charm.measure(
      meshes,
      (mesh) => chains.length === 0 || chains.includes(mesh)
    );
    return charm;
  }

  async repaint(seed: number) {
    await Promise.all(this.materials.map((material) => material.repaint(seed)));
  }

  /** Hangs it on a weapon, whose own space is `parent`'s. */
  attach(parent: THREE.Object3D) {
    const own = this.bone.parent ?? this.root;
    if (own !== this.root) {
      // The exporter turned the model upright and into metres: undo it.
      own.updateMatrix();
      own.matrix
        .clone()
        .invert()
        .decompose(this.root.position, this.root.quaternion, this.root.scale);
    }
    this.holder.add(this.root);
    parent.add(this.holder);
  }

  /**
   * Hangs it from the surface closest to a point; returns where that is. The
   * weapon's own points say how much it has to lean out to rest on them.
   */
  place(
    markup: Markup,
    middle: THREE.Vector3,
    weapon: Float32Array,
    wanted?: THREE.Vector3
  ) {
    const target = wanted ?? markup.charmHome;
    if (!target) {
      return undefined;
    }
    const { normal, point } = closest(markup.charmSurfaces, target, middle);
    const { max, min } = this.ring;
    // Its back is against the surface, on whichever side of the weapon.
    const side = normal.y < 0 ? -1 : 1;
    const hook = point.clone().addScaledVector(normal, (max.y - min.y) / 2);
    const top = new THREE.Vector3(
      (min.x + max.x) / 2,
      (min.y + max.y) / 2,
      max.z
    );
    let lean = 0;
    for (let i = 0; i < weapon.length; i += 3) {
      const across = (weapon[i] - hook.x) * side + top.x;
      const depth = hook.z - weapon[i + 2];
      const back = this.back[Math.floor(depth / SLICE)];
      if (
        back === undefined ||
        across < this.body.min.x ||
        across > this.body.max.x
      ) {
        continue;
      }
      const inside = (weapon[i + 1] - hook.y) * side - (back - top.y);
      if (inside > 0) {
        lean = Math.max(lean, Math.atan2(inside, Math.max(depth, SLICE * 4)));
      }
    }
    this.holder.rotation.set(
      Math.min(lean, MAX_LEAN),
      0,
      side < 0 ? Math.PI : 0,
      "ZXY"
    );
    this.holder.position
      .copy(hook)
      .sub(top.applyQuaternion(this.holder.quaternion));
    return point;
  }

  dispose() {
    this.holder.removeFromParent();
    this.stickers?.dispose();
    this.root.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
      }
    });
    this.materials.forEach(({ material }) => material.dispose());
  }

  private async hold(
    sticker: NonNullable<CharmLook["sticker"]>,
    renderer: THREE.WebGLRenderer,
    loadJson: LoadJson,
    small: boolean
  ) {
    const set = new StickerSet(renderer, this.textures, loadJson, small);
    this.stickers = set;
    await set.set([
      {
        materialPath: sticker.materialPath,
        offset: [0, 0],
        rotation: 0,
        scale: 1,
        wear: 0
      }
    ]);
    for (const { holdsSticker, material } of this.materials) {
      if (holdsSticker && material.map) {
        addStickers(material, set, { mask: null });
        material.map = printLabel(material.map, sticker);
      }
    }
  }

  private get bone() {
    return this.root.getObjectByName("joint1") ?? this.root;
  }

  /** The ring's size, as modelled: it is what touches the weapon. */
  private measure(meshes: THREE.Mesh[], isRing: (mesh: THREE.Mesh) => boolean) {
    this.root.updateMatrixWorld(true);
    const inverse = (this.bone.parent ?? this.root).matrixWorld
      .clone()
      .invert();
    const point = new THREE.Vector3();
    const points: THREE.Vector3[] = [];
    for (const mesh of meshes) {
      const { count } = mesh.geometry.getAttribute("position");
      for (let i = 0; i < count; i++) {
        mesh.getVertexPosition(i, point);
        point.applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        points.push(point.clone());
        this.body.expandByPoint(point);
        if (isRing(mesh)) {
          this.ring.expandByPoint(point);
        }
      }
    }
    for (const { y, z } of points) {
      const slice = Math.floor((this.ring.max.z - z) / SLICE);
      // The ring itself is meant to touch the weapon.
      if (z < this.ring.max.z - RING) {
        this.back[slice] = Math.min(this.back[slice] ?? Infinity, y);
      }
    }
  }
}

/** The closest point of some quads, and the way they face from the middle. */
export function closest(
  quads: THREE.Vector3[][],
  target: THREE.Vector3,
  middle: THREE.Vector3
) {
  const triangle = new THREE.Triangle();
  const candidate = new THREE.Vector3();
  const point = target.clone();
  const normal = new THREE.Vector3(0, 1, 0);
  let distance = Infinity;
  for (const [a, b, c, d] of quads) {
    for (const [x, y, z] of [
      [a, b, c],
      [b, d, c]
    ]) {
      triangle.set(x, y, z);
      triangle.closestPointToPoint(target, candidate);
      const away = candidate.distanceToSquared(target);
      if (away < distance) {
        distance = away;
        point.copy(candidate);
        triangle.getNormal(normal);
      }
    }
  }
  if (normal.dot(point.clone().sub(middle)) < 0) {
    normal.negate();
  }
  return { normal, point };
}
