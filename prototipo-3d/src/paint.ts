import * as THREE from "three";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";
import { missingFeatures } from "./features";
import { fragment, STYLES, VERTEX } from "./paint-glsl";
import type { Params, Recipe, Value } from "./recipe";

export interface PaintResult {
  color: THREE.Texture;
  surface: THREE.Texture;
  style: string;
  missing: string[];
  dispose(): void;
}

export class Textures {
  private readonly cache = new Map<string, Promise<THREE.Texture>>();
  private readonly loader = new THREE.TextureLoader();

  constructor(
    private readonly small: boolean,
    private readonly anisotropy: number
  ) {}

  url(path: string): string {
    return `/game${this.small ? path.replace("/textures/", "/textures/512/") : path}`;
  }

  load(path: string, srgb: boolean): Promise<THREE.Texture> {
    const key = `${path}|${srgb}`;
    const cached =
      this.cache.get(key) ??
      (path.endsWith(".exr") ? this.exr(path) : this.image(path, srgb));
    this.cache.set(key, cached);
    return cached;
  }

  private async image(path: string, srgb: boolean) {
    const texture = await this.loader.loadAsync(this.url(path));
    texture.flipY = false;
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = this.anisotropy;
    return texture;
  }

  /** EXRLoader stores rows bottom-up; the glTF UVs count from the top. */
  private async exr(path: string) {
    const texture = await new EXRLoader()
      .setDataType(THREE.FloatType)
      .loadAsync(this.url(path));
    const { data, height } = texture.image as unknown as {
      data: Float32Array;
      height: number;
    };
    const row = data.length / height;
    const flipped = new Float32Array(data.length);
    for (let y = 0; y < height; y++) {
      flipped.set(
        data.subarray(y * row, (y + 1) * row),
        (height - 1 - y) * row
      );
    }
    data.set(flipped);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  async dispose() {
    for (const texture of this.cache.values()) {
      (await texture.catch(() => undefined))?.dispose();
    }
  }
}

function plain(r: number, g: number, b: number, a: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  texture.needsUpdate = true;
  return texture;
}

const number = (value: Value | undefined, fallback: number) =>
  typeof value === "number" ? value : fallback;
const list = (value: Value | undefined, fallback: number[]) =>
  Array.isArray(value) ? value : fallback;

/** Rows of a texture placement: scale and rotation around the UV centre. */
export function placement(
  scale: number,
  degrees: number,
  offset: number[]
): [THREE.Vector4, THREE.Vector4] {
  const round = (value: number) => Math.floor((value + 0.005) * 100) / 100;
  const s = round(scale);
  const angle = (round(degrees) * 3.14159) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const half = 0.5 / (s || 1);
  const x = half * cos + half * sin;
  const y = x * -sin + half * cos;
  return [
    new THREE.Vector4(
      cos * s,
      -sin * s,
      0,
      s * (cos * x - sin * y) + round(offset[0]) - 0.5
    ),
    new THREE.Vector4(
      sin * s,
      cos * s,
      0,
      s * (sin * x + cos * y) + round(offset[1]) - 0.5
    )
  ];
}

function placementOf(params: Params, kind: string, projected = false) {
  const ignoreSize = number(params.g_bIgnoreWeaponSizeScale, 0) !== 0;
  // Patterns projected onto the weapon scale with its length (36 is the
  // reference length); the others scale with how densely its UVs are packed.
  const size = projected
    ? number(params.g_flWeaponLength1, 36) / 36
    : number(params.g_flUvScale1, 1);
  return placement(
    number(params[`g_fl${kind}TexCoordScale`], 1) * (ignoreSize ? 1 : size),
    number(params[`g_fl${kind}TexCoordRotation`], 0),
    list(params[`g_v${kind}TexCoordOffset`], [0, 0])
  );
}

const WRAPPING: Record<number, THREE.Wrapping> = {
  1: THREE.MirroredRepeatWrapping,
  2: THREE.ClampToEdgeWrapping
};

/** Paints a skin into colour and roughness/metalness textures. */
export async function paint(
  renderer: THREE.WebGLRenderer,
  textures: Textures,
  recipe: Recipe,
  size: number
): Promise<PaintResult> {
  const { color: p, metalness: m } = recipe;
  const style = number(p.F_PAINT_STYLE, 0);
  if (!(style in STYLES)) {
    throw new Error(`Estilo de pintura ${style} desconhecido`);
  }
  const white = plain(255, 255, 255, 255);
  const black = plain(0, 0, 0, 0);
  const texture = (
    source: Params,
    name: string,
    srgb: boolean,
    fallback: THREE.Texture
  ) => {
    const path = source[name];
    return typeof path === "string" && path !== ""
      ? textures.load(path, srgb)
      : Promise.resolve(fallback);
  };
  const usesPattern = ![0, 3].includes(style);
  const projected = [2, 5].includes(style);
  const hasRoughMap = number(m.F_ROUGHNESS_TEXTURE, 0) !== 0;
  const hasMetalMap = number(m.F_METALNESS_TEXTURE, 0) !== 0;
  const hasPearlMask = number(m.F_PEARLESCENCE_MASK, 0) !== 0;
  const [
    pattern,
    wear,
    grunge,
    ao,
    masks,
    position,
    surface,
    weapon,
    weaponSurface,
    rough,
    metal,
    pearl
  ] = await Promise.all([
    usesPattern ? texture(p, "g_tPattern", style >= 6, white) : white,
    texture(p, "g_tWear", false, white),
    texture(p, "g_tGrunge", true, white),
    texture(p, "g_tAmbientOcclusion", true, white),
    texture(p, "g_tMasks", false, black),
    projected ? texture(p, "g_tPosition", false, black) : black,
    projected ? texture(p, "g_tSurface", false, white) : white,
    texture(p, "g_tColor", true, white),
    texture(m, "g_tMetalness", false, white),
    hasRoughMap ? texture(m, "g_tPaintRoughness", false, white) : white,
    hasMetalMap ? texture(m, "g_tPaintMetalness", false, white) : white,
    hasPearlMask ? texture(m, "g_tPearlescenceMask", false, white) : white
  ]);
  const wrap = (value: Value | undefined) =>
    WRAPPING[number(value, 0)] ?? THREE.RepeatWrapping;
  if (usesPattern && pattern !== white) {
    pattern.wrapS = wrap(p.g_nPatternTextureHorizontalSampling);
    pattern.wrapT = wrap(p.g_nPatternTextureVerticalSampling);
    pattern.needsUpdate = true;
  }
  const vec4 = (value: Value | undefined, fallback: number) =>
    new THREE.Vector4(
      ...(list(value, [fallback, fallback, fallback, fallback]) as [number])
    );
  const durability = vec4(p.g_vPaintDurability, 0);
  const [pattern0, pattern1] = placementOf(p, "Pattern", projected);
  const [wear0, wear1] = placementOf(p, "Wear");
  const [grunge0, grunge1] = placementOf(p, "Grunge");
  const spray = list(p.g_vSprayBlend, [1, 1]);
  const uniforms = {
    uAoMap: ao,
    uBrightness: number(p.g_flColorBrightness, 1),
    uColorAdjust: number(p.g_nColorAdjustmentMode, 1),
    uColors: [0, 1, 2, 3].map((i) => {
      const [r, g, b] = list(p[`g_vColor${i}`], [0, 0, 0]);
      return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
    }),
    uDurability: new THREE.Vector4(1, 1, 1, 1).sub(durability),
    uGrunge0: grunge0,
    uGrunge1: grunge1,
    uGrungeMap: grunge,
    uHasRoughMap: hasRoughMap,
    uMasksMap: masks,
    uMetal4: vec4(p.g_vPaintMetalness, 0),
    uMetalMap: metal,
    uPaintMetal: number(p.g_flPaintMetalness, 0),
    uPattern0: pattern0,
    uPattern1: pattern1,
    uPatternMap: pattern,
    uPearlMap: pearl,
    uPositionMap: position,
    uRough: number(m.g_flPaintRoughness, style >= 6 ? 0.38 : 0.2),
    uRough4: vec4(p.g_vPaintRoughness, 0.6),
    uRoughMap: rough,
    uRoughPerColor: number(p.F_ROUGHNESS_PER_COLOR, 0) !== 0,
    uSoftness: number(p.g_fWearSoftness, 0),
    uSpray: new THREE.Vector3(number(p.g_bBiasSpray, 0), spray[0], spray[1]),
    uSurfaceMap: surface,
    uWear: number(p.g_flWearAmount, 0),
    uWear0: wear0,
    uWear1: wear1,
    uWearMap: wear,
    uWeaponMap: weapon,
    uWeaponSurfaceMap: weaponSurface
  };
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    fragmentShader: fragment(style),
    glslVersion: THREE.GLSL3,
    uniforms: Object.fromEntries(
      Object.entries(uniforms).map(([name, value]) => [name, { value }])
    ),
    vertexShader: VERTEX
  });
  const target = new THREE.WebGLRenderTarget(size, size, {
    count: 2,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    type: THREE.HalfFloatType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping
  });
  for (const output of target.textures) {
    output.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  material.dispose();
  return {
    color: target.textures[0],
    dispose: () => target.dispose(),
    missing: missingFeatures(recipe),
    style: STYLES[style].name,
    surface: target.textures[1]
  };
}
