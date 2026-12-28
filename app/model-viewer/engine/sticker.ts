// Stickers: what each one's material says, its textures packed into one array
// (WebGL only has 16 texture units, and the weapon uses most), and the layer
// that draws them over a weapon.
import * as THREE from "three";
import type { LoadJson, Params } from "./recipe";
import { readMaterial } from "./recipe";
import { MAX_STICKERS, STICKER_GLSL } from "./sticker-glsl";
import type { Textures } from "./textures";

export { MAX_STICKERS };

/** A sticker's place on the weapon's sticker coordinates. */
export interface Placement {
  offset: [number, number];
  scale: number;
  /** In turns. */
  rotation: number;
}

export interface WornSticker extends Placement {
  materialPath: string;
  wear: number;
}

const KINDS = ["Metallic", "Holographic", "Glitter", "PaperBacking"];
const RULES = [
  "AutomaticPBRColorFitting",
  "LegacyTintMultiply",
  "PreserveRoughness",
  "ClampSpectrumV"
];
const MORE_RULES = ["FoilUsingGlitterMask", "SelfIllum"];

/** Each texture's side in the array; stickers are 1024 wide at most. */
const SIDE = { large: 1024, small: 512 };

const COPY = {
  fragmentShader: `precision highp float;
uniform sampler2D source;
in vec2 vUv;
out vec4 color;
void main() { color = texture(source, vUv); }`,
  vertexShader: `in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
};

const list = <T>(make: () => T) => Array.from({ length: MAX_STICKERS }, make);
/** three.js sends whole number and true or false uniforms as they come. */
const whole = (size: number) => ({
  value: new Int32Array(MAX_STICKERS * size)
});

function createUniforms() {
  return {
    uStickerActive: { value: -1 },
    uStickerBoost: { value: list(() => new THREE.Vector3(1, 1, 1)) },
    uStickerCount: { value: 0 },
    uStickerKind: whole(4),
    uStickerLayers: whole(4),
    uStickerMoreLayers: whole(2),
    uStickerMoreRules: whole(2),
    uStickerPlace: { value: list(() => new THREE.Vector4(0, 0, 1, 0)) },
    uStickerRules: whole(4),
    uStickerTextures: { value: null as THREE.Texture | null },
    uStickerTint: { value: list(() => new THREE.Vector4(1, 1, 1, 0)) },
    uStickerWear: { value: list(() => new THREE.Vector4(1, 1, 1, 0)) }
  };
}

/** The stickers of one item, whichever of its materials draw them. */
export class StickerSet {
  readonly uniforms = createUniforms();
  private array: THREE.WebGLArrayRenderTarget | undefined;
  private packed = "";
  private worn: WornSticker[] = [];

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly textures: Textures,
    private readonly loadJson: LoadJson,
    private readonly small: boolean
  ) {}

  get placements(): readonly Placement[] {
    return this.worn;
  }

  async set(stickers: WornSticker[]) {
    const worn = stickers.slice(0, MAX_STICKERS);
    const materials = await Promise.all(
      worn.map(async ({ materialPath }) =>
        readMaterial(await this.loadJson(materialPath))
      )
    );
    const { uniforms } = this;
    const layers = await this.pack(materials);
    materials.forEach((material, i) => {
      const number = (name: string, fallback: number) => {
        const value = material[`g_${name}Sticker0`];
        return typeof value === "number" ? value : fallback;
      };
      const flags = (names: string[]) =>
        names.map((name) => Number(number(`b${name}`, 0) !== 0));
      const layer = (name: string) =>
        layers.get(String(material[`g_t${name}`])) ?? -1;
      uniforms.uStickerKind.value.set(flags(KINDS), i * 4);
      uniforms.uStickerRules.value.set(flags(RULES), i * 4);
      uniforms.uStickerMoreRules.value.set(flags(MORE_RULES), i * 2);
      uniforms.uStickerLayers.value.set(
        [
          layer("Sticker0"),
          layer("NormalRoughnessSticker0"),
          layer("SfxMaskSticker0"),
          layer("HoloSpectrumSticker0")
        ],
        i * 4
      );
      uniforms.uStickerMoreLayers.value.set(
        [layer("GlitterNormalSticker0"), layer("StickerScratches")],
        i * 2
      );
      const tint = new THREE.Color().setRGB(
        ...(((material.g_vColorTintSticker0 as number[] | undefined)?.slice(
          0,
          3
        ) as [number, number, number] | undefined) ?? [1, 1, 1]),
        THREE.SRGBColorSpace
      );
      uniforms.uStickerTint.value[i].set(
        tint.r,
        tint.g,
        tint.b,
        1 - number("flTintSaturate", 1)
      );
      uniforms.uStickerBoost.value[i].set(
        number("flColorBoost", 1),
        number("flSfxColorBoost", 1),
        number("flGlitterScale", 1)
      );
      const [alpha, edge] = (material.g_vWearBiasSticker0 as
        number[] | undefined) ?? [1, 1];
      uniforms.uStickerWear.value[i].set(
        alpha,
        edge,
        number("fWearScratches", 1),
        worn[i].wear
      );
    });
    this.worn = worn;
    this.place(worn);
    uniforms.uStickerCount.value = worn.length;
  }

  /** Moves the stickers there are, without loading anything. */
  place(placements: readonly Placement[]) {
    this.worn = this.worn.map((sticker, i) => ({
      ...sticker,
      ...placements[i]
    }));
    placements.slice(0, MAX_STICKERS).forEach((place, i) => {
      this.uniforms.uStickerPlace.value[i].set(
        place.offset[0],
        place.offset[1],
        place.scale,
        place.rotation * Math.PI * 2
      );
    });
  }

  /** The topmost sticker at a point of the weapon's sticker coordinates. */
  at(point: THREE.Vector2): number | undefined {
    for (let i = this.worn.length - 1; i >= 0; i--) {
      const { x, y } = toSticker(point, this.worn[i]);
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1) {
        return i;
      }
    }
    return undefined;
  }

  dispose() {
    this.array?.dispose();
  }

  /** The layer of every texture; repeated ones are only stored once. */
  private async pack(materials: Params[]) {
    const names = [
      "g_tSticker0",
      "g_tNormalRoughnessSticker0",
      "g_tSfxMaskSticker0",
      "g_tHoloSpectrumSticker0",
      "g_tGlitterNormalSticker0",
      "g_tStickerScratches"
    ];
    const paths = [
      ...new Set(
        materials
          .flatMap((material) => names.map((name) => material[name]))
          .filter((path): path is string => typeof path === "string")
      )
    ];
    const layers = new Map(paths.map((path, i) => [path, i]));
    const key = paths.join();
    if (key === this.packed || paths.length === 0) {
      return layers;
    }
    const sources = await Promise.all(
      paths.map((path) => this.textures.load(path, false))
    );
    const { renderer } = this;
    const side = this.small ? SIDE.small : SIDE.large;
    const array = new THREE.WebGLArrayRenderTarget(side, side, paths.length, {
      anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
      depthBuffer: false,
      generateMipmaps: true,
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearMipmapLinearFilter
    });
    const material = new THREE.RawShaderMaterial({
      ...COPY,
      blending: THREE.NoBlending,
      depthTest: false,
      glslVersion: THREE.GLSL3,
      uniforms: { source: { value: null } }
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    const camera = new THREE.Camera();
    const target = renderer.getRenderTarget();
    sources.forEach((source, layer) => {
      material.uniforms.source.value = source;
      renderer.setRenderTarget(array, layer);
      renderer.render(quad, camera);
    });
    renderer.setRenderTarget(target);
    quad.geometry.dispose();
    material.dispose();
    this.array?.dispose();
    this.array = array;
    this.packed = key;
    this.uniforms.uStickerTextures.value = array.texture;
    return layers;
  }
}

/** Where a point of the weapon's sticker coordinates falls on a sticker. */
export function toSticker(
  { x, y }: { x: number; y: number },
  { offset, rotation, scale }: Placement
) {
  const dx = (x - 0.5 - offset[0]) * Math.abs(scale);
  const dy = (y - 0.5 - offset[1]) * Math.abs(scale);
  const cos = Math.cos(rotation * Math.PI * 2);
  const sin = Math.sin(rotation * Math.PI * 2);
  return { x: dx * cos - dy * sin + 0.5, y: dx * sin + dy * cos + 0.5 };
}

/** Draws the set over a material that has sticker coordinates (its `uv1`). */
export function addStickers(
  material: THREE.MeshStandardMaterial,
  set: StickerSet,
  {
    isGap = false,
    mask
  }: {
    /** Only there to carry stickers across the gaps between two parts. */
    isGap?: boolean;
    /** Where they stick (red) and what wears off first (green). */
    mask: THREE.Texture | null;
  }
) {
  const compile = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () =>
    [key, "stickers", isGap, mask !== null].join();
  material.onBeforeCompile = (shader, renderer) => {
    compile(shader, renderer);
    Object.assign(shader.uniforms, set.uniforms, {
      uStickerMask: { value: mask }
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
#ifndef USE_UV1
attribute vec2 uv1;
#endif
varying vec2 vSticker;
varying vec2 vStickerMask;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vSticker = uv1;
vStickerMask = uv;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
${STICKER_GLSL}
uniform sampler2D uStickerMask;
varying vec2 vSticker;
varying vec2 vStickerMask;
vec3 stickerGlow = vec3(0.0);`
      )
      .replace(
        "#include <lights_physical_fragment>",
        `{
  vec2 mask = ${mask ? "texture2D(uStickerMask, vStickerMask).rg" : "vec2(1.0, 0.5)"};
  vec2 pointDx = dFdx(vSticker), pointDy = dFdy(vSticker);
  vec3 placeDx = dFdx(-vViewPosition), placeDy = dFdy(-vViewPosition);
  vec3 stickerView = normalize(vViewPosition);
  float covered = 0.0;
  for (int i = 0; i < MAX_STICKERS; i++) {
    if (i >= uStickerCount || mask.r <= 0.0) break;
    vec4 place = uStickerPlace[i];
    float c = cos(place.w) * abs(place.z), s = sin(place.w) * abs(place.z);
    mat2 turn = mat2(c, s, -s, c);
    vec2 uv = turn * (vSticker - 0.5 - place.xy) + 0.5;
    if (uv != clamp(uv, 0.0, 1.0)) continue;
    vec2 uvDx = turn * pointDx, uvDy = turn * pointDy;
    Sticker one = sticker(i, uv, uvDx, uvDy, mask.g, stickerView, nonPerturbedNormal, nonPerturbedNormal,
      stickerFrame(placeDx, placeDy, uvDx, uvDy, nonPerturbedNormal));
    float a = one.alpha * mask.r;
    if (i == uStickerActive) {
      one.color = min(one.color * 1.6 + 0.02, 1.0);
      vec2 edge = min(uv, 1.0 - uv) / max(fwidth(uv), 1e-6);
      if (min(edge.x, edge.y) < 1.5) {
        one.color = vec3(0.1, 0.45, 1.0);
        one.glow = vec3(0.05, 0.25, 0.7);
        one.metalness = 0.0;
        a = 1.0;
      }
    }
    float over = ${isGap ? "covered == 0.0 ? 1.0 : a" : "a"};
    diffuseColor.rgb = mix(diffuseColor.rgb, one.color, over);
    normal = normalize(mix(normal, one.normal, over));
    roughnessFactor = mix(roughnessFactor, one.roughness, over);
    metalnessFactor = mix(metalnessFactor, one.metalness, over);
    totalEmissiveRadiance *= 1.0 - a;
    stickerGlow = mix(stickerGlow, vec3(0.0), a) + one.glow * a;
    covered = 1.0 - (1.0 - covered) * (1.0 - a);
  }
  ${isGap ? "diffuseColor.a = covered;\n  if (covered < 0.01) discard;" : ""}
  totalEmissiveRadiance += stickerGlow;
}
#include <lights_physical_fragment>`
      );
  };
  material.needsUpdate = true;
}
