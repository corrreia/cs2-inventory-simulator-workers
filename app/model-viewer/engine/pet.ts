// The pets' plumage. Their materials derive hue, brightness, contrast, and
// which part of a feather texture to use from attributes the game picks per
// pet; here they are the variations to choose from.
import * as THREE from "three";
import { evaluate, type Operand } from "./expression";
import type { Params, Raw } from "./recipe";
import type { Textures } from "./textures";

export type PetTrait =
  | "featherHue"
  | "featherSaturation"
  | "featherContrast"
  | "featherPattern"
  | "hue"
  | "saturation"
  | "brightness"
  | "contrast"
  | "iridescence"
  | "speckles"
  | "speckleSize"
  | "speckleX"
  | "speckleY";

export interface PetAttribute {
  name: string;
  /** Undefined for an attribute this code doesn't know. */
  trait?: PetTrait;
  /** How many distinct values it has, when it only picks one of several. */
  steps?: number;
}

const TRAITS: [RegExp, PetTrait][] = [
  [/DetailHue$/, "featherHue"],
  [/DetailSaturation$/, "featherSaturation"],
  [/DetailContrast$/, "featherContrast"],
  [/UVOffset$/, "featherPattern"],
  [/hue$/i, "hue"],
  [/saturation$/i, "saturation"],
  [/brightness$/i, "brightness"],
  [/contrast$/i, "contrast"],
  [/Iridescence$/, "iridescence"],
  [/speckle$/, "speckles"],
  [/detail_scale$/, "speckleSize"],
  [/ushift$/, "speckleX"],
  [/vshift$/, "speckleY"]
];

export const dynamicParams = (raw: Raw): Record<string, string> =>
  Object.fromEntries(
    (raw.m_dynamicParams ?? []).map(
      (entry: { m_name: string; m_value: string }) => [
        entry.m_name,
        entry.m_value
          .replaceAll("\\n", "\n")
          .replace(/\breturn\b/g, "")
          .replaceAll("$", "")
      ]
    )
  );

/** The attributes these materials actually use. */
export function petAttributes(materials: Raw[]): PetAttribute[] {
  const names = new Set<string>();
  const sources = materials.flatMap((raw) => Object.values(dynamicParams(raw)));
  for (const source of sources) {
    for (const [name] of source.matchAll(/\b[A-Za-z]\w*_\w+|\bChicken\w+/g)) {
      names.add(name);
    }
  }
  return [...names]
    .map((name) => {
      const columns = sources
        .find((source) => source.includes(name) && /v0\*8|v0\*4/.test(source))
        ?.includes("v0*8")
        ? 8
        : 4;
      return {
        name,
        steps: /UVOffset$/.test(name) ? columns : undefined,
        trait: TRAITS.find(([pattern]) => pattern.test(name))?.[1]
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Colour adjustments shared by every material of the game that has them. */
export const ADJUSTED = `
const vec3 ADJUST_LUMA = vec3(0.2125, 0.7154, 0.0721);
// x hue in radians, y saturation, z contrast, w brightness.
vec3 adjusted(vec3 color, vec4 by) {
  vec3 c = clamp(mix(vec3(0.5), color, by.z) * by.w, 0.0, 1.0), axis = vec3(0.57735);
  float high = max(c.r, max(c.g, c.b));
  float saturation = high == 0.0 ? 0.0 : (high - min(c.r, min(c.g, c.b))) / high;
  vec3 turned = c * cos(by.x) + cross(axis, c) * sin(by.x) + axis * dot(axis, c) * (1.0 - cos(by.x));
  c = mix(vec3(dot(c, ADJUST_LUMA)), turned, pow(saturation, 0.125));
  return clamp(mix(vec3(dot(c, ADJUST_LUMA)), c, by.y), 0.0, 1.0);
}
`;

const FUNCTIONS = `
uniform sampler2D uDetail, uTintMask, uGloss, uThickness;
uniform vec4 uAdjust, uDetailAdjust, uDetailPlace, uIridescence;
uniform float uDetailBlend;
uniform vec3 uSheen;
${ADJUSTED}`;

export interface PetMaterial {
  material: THREE.MeshPhysicalMaterial;
  update(attributes: Record<string, number>): void;
}

export async function petMaterial(
  raw: Raw,
  source: Params,
  textures: Textures
): Promise<PetMaterial> {
  const load = (name: string, srgb: boolean) => {
    const path = source[name];
    return typeof path === "string" && path !== ""
      ? textures.load(path, srgb)
      : null;
  };
  const [color, normal, ao, cloth, detail, mask, gloss, thickness] =
    await Promise.all([
      load("g_tColor", true),
      load("g_tNormal", false),
      load("g_tAmbientOcclusion", false),
      load("g_tMetalness", false),
      load("g_tDetail", true),
      load("g_tTintMask", false),
      load("g_tAnisoGloss", false),
      load("g_tIridescentThickness_Mask", false)
    ]);
  const on = (name: string) => Number(source[name] ?? 0) !== 0;
  const isCloth = on("F_CLOTH_SHADING");
  const isAnisotropic = on("F_ANISOTROPIC_GLOSS") && gloss !== null;
  const isIridescent = on("F_IRIDESCENCE") && thickness !== null;
  const [red, green, blue] = [source.g_flSheenTintColor ?? [1, 1, 1]].flat();
  const sheenColor = new THREE.Color()
    .setRGB(Number(red), Number(green), Number(blue), THREE.SRGBColorSpace)
    .multiplyScalar(Number(source.g_flSheenScale ?? 0.667));
  const material = new THREE.MeshPhysicalMaterial({
    alphaToCoverage: on("F_ALPHA_TEST"),
    alphaTest: on("F_ALPHA_TEST")
      ? Number(source.g_flAlphaTestReference ?? 0.5)
      : 0,
    aoMap: ao,
    map: color,
    metalness: 0,
    normalMap: normal,
    side: on("F_RENDER_BACKFACES") ? THREE.DoubleSide : THREE.FrontSide
  });
  if (isCloth) {
    material.sheen = 1;
    material.sheenRoughness = 0.6;
    material.sheenColorMap = cloth;
  }
  if (isAnisotropic) {
    material.anisotropy = 0.6;
  }
  const uniforms = {
    uAdjust: { value: new THREE.Vector4(0, 1, 1, 1) },
    uDetail: { value: detail },
    uDetailAdjust: { value: new THREE.Vector4(0, 1, 1, 1) },
    uDetailBlend: { value: 0 },
    uDetailPlace: { value: new THREE.Vector4(1, 1, 0, 0) },
    uGloss: { value: gloss },
    uIridescence: { value: new THREE.Vector4() },
    uSheen: { value: sheenColor },
    uThickness: { value: thickness },
    uTintMask: { value: mask }
  };
  const maskMode = Number(source.g_nMaskDetailTextureByTintMask ?? 0);
  const roughness = isAnisotropic
    ? "dot(texture2D(uGloss, vMapUv).rg, vec2(0.5))"
    : normal
      ? "texture2D(normalMap, vNormalMapUv).a"
      : "0.8";
  material.customProgramCacheKey = () =>
    ["pet", isCloth, isIridescent, maskMode, mask !== null, roughness].join();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FUNCTIONS}`)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
{
  float tint = ${mask ? "texture2D(uTintMask, vMapUv).r" : "1.0"};
  vec3 detail = adjusted(texture2D(uDetail, (vMapUv - 0.5) * uDetailPlace.xy + 0.5 + uDetailPlace.zw).rgb, uDetailAdjust);
  float blend = uDetailBlend * ${["1.0", "tint", "(1.0 - tint)"][maskMode] ?? "1.0"};
  vec3 base = mix(diffuseColor.rgb, diffuseColor.rgb * detail, blend);
  diffuseColor.rgb = mix(base, adjusted(base, uAdjust), tint);
}`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `float roughnessFactor = ${roughness};`
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
${isCloth ? "material.sheenColor = clamp(uSheen * sqrt(diffuseColor.rgb), 0.0, 1.0) * 0.35 * texture2D(sheenColorMap, vSheenColorMapUv).b;" : ""}
${
  isIridescent
    ? `{
  vec4 film = texture2D(uThickness, vMapUv);
  float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  // The film only colours the reflection: a hue, as saturated as the mask.
  float turn = (1.0 - facing) * uIridescence.z + film.r + uIridescence.y;
  vec3 hue = clamp(abs(fract(turn + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  vec3 tint = max(vec3(0.0), 1.0 - film.g * uIridescence.x * (1.0 - hue));
  material.specularColor *= tint;
  material.specularColorBlended *= tint;
}`
    : ""
}`
      );
  };

  const expressions = dynamicParams(raw);
  return {
    material,
    update(attributes) {
      const value = (name: string, fallback: Operand): number[] => {
        const expression = expressions[name];
        const result = expression
          ? evaluate(
              expression,
              (attribute) => attributes[attribute] ?? 0.5,
              () => 0
            )
          : (source[name] as Operand | undefined);
        return [result ?? fallback].flat();
      };
      const read = (name: string, fallback: number) => value(name, fallback)[0];
      const adjust = (prefix: string) =>
        [
          THREE.MathUtils.degToRad(read(`${prefix}HueShift`, 0)),
          read(`${prefix}Saturation`, 1),
          read(`${prefix}Contrast`, 1),
          read(`${prefix}Brightness`, 1)
        ] as const;
      uniforms.uAdjust.value.set(...adjust("g_f"));
      uniforms.uDetailAdjust.value.set(...adjust("g_fDetail"));
      uniforms.uDetailBlend.value = detail
        ? read("g_fDetailBlendFactor", 1)
        : 0;
      const [sx, sy = sx] = value("g_vDetailTexCoordScale", [1, 1]);
      const [ox, oy = ox] = value("g_vDetailTexCoordOffset", [0, 0]);
      uniforms.uDetailPlace.value.set(sx, sy, ox, oy);
      uniforms.uIridescence.value.set(
        read("g_flIridescentStrength", 0),
        read("g_flIridescentHueShift", 0),
        read("g_flIridescentFresnelStrength", 0),
        0
      );
    }
  };
}
