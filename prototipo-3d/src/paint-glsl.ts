// Paint formulas adapted from ChainSkins/cs2-3d-viewer
// (src/lib/materials/weapon-glsl.ts and weapon.ts), MIT License,
// Copyright (c) 2026 ChainSkins. See ../LICENSE-cs2-3d-viewer.txt.
// That project states that the formulas were ported from the game's own
// shaders, which belong to Valve.
//
// Here they run once per skin into two UV-space textures (as the game does)
// instead of on every frame inside the weapon's material.

const HELPERS = `
const vec3 LUMA = vec3(0.2125, 0.7154, 0.0721);
const vec3 PAINT_LEVELS = vec3(0.045, 1.3219327, 1.0);
const vec3 METAL_LEVELS = vec3(0.08, 1.3219327, 1.0);
float luma(vec3 c) { return dot(c, LUMA); }
float maxc(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec2 place(vec2 p, vec4 a, vec4 b) { return vec2(dot(p, a.xy) + a.w, dot(p, b.xy) + b.w); }
vec3 albedoLevels(vec3 c, vec3 source, vec3 levels) {
  vec3 n = normalize(max(vec3(0.0003), c));
  float level = mix(min(levels.x, luma(source)), levels.z, clamp(pow(maxc(c), levels.y), 0.0, 1.0));
  return mix(c, n * level / maxc(n), uWear);
}
float band(float a) { return smoothstep(0.5, 0.6, a) * smoothstep(1.0, 0.9, a); }
float pick(vec4 v, vec3 w) { return mix(mix(mix(v.x, v.y, w.x), v.z, w.y), v.w, w.z); }
vec3 pickColor(vec3 w) { return mix(mix(mix(uColors[0], uColors[1], w.x), uColors[2], w.y), uColors[3], w.z); }
float wornAt(float x, float soft) { return smoothstep(0.58 - soft, 0.68 + soft, x); }
vec3 layeredWear(vec3 rgb, float x, float s) {
  vec3 t = vec3(0.56, 0.54, 0.52) - vec3(0.06, 0.12, 0.18) * uWear;
  return rgb * vec3(smoothstep(0.58 + s, t.x - s, x), smoothstep(t.x + s, t.y - s, x), smoothstep(t.y + s, t.z - s, x));
}
vec4 project(vec3 position, vec3 normal, bool clampLength) {
  vec3 p = position * 2.0;
  vec2 side = place(p.yz, uPattern0, uPattern1);
  vec2 front = place(p.xz, uPattern0, uPattern1);
  vec2 top = place(p.yx, uPattern0, uPattern1);
  if (clampLength) { side.x = clamp(side.x, 0.002, 0.998); top.x = clamp(top.x, 0.002, 0.998); }
  vec4 color = mix(texture(uPatternMap, side), texture(uPatternMap, front), uSpray.y * pow(abs(normal.y), 7.0));
  return mix(color, texture(uPatternMap, top), uSpray.z * pow(abs(normal.z), 7.0));
}`;

// Every style sets: paint (colour), kept (0 = bare weapon), rough, metal.
const SOLID = `
  float durability = pick(uDurability, masks.rgb);
  float worn = wornAt(exposure * durability, uSoftness * durability);
  metal = pick(uMetal4, masks.rgb);
  vec3 color = pickColor(masks.rgb);
  paint = albedoLevels(color * dirt.rgb, color, mix(PAINT_LEVELS, METAL_LEVELS, metal));
  rough = min(1.0, (uRoughPerColor ? pick(uRough4, masks.rgb) : roughness) + (1.0 - dirt.a) * uWear * uWear * 0.5);
  kept = 1.0 - worn;`;

const HYDRO = `
  vec4 pattern = texture(uPatternMap, place(vUv, uPattern0, uPattern1));
  float durability = mix(mix(pick(uDurability, pattern.rgb), uDurability.z, masks.g), uDurability.w, masks.b);
  float x = (exposure + band(pattern.a)) * max(clamp(masks.g + masks.b, 0.0, 1.0), smoothstep(0.0, 0.5, pattern.a)) * durability;
  vec3 layers = layeredWear(pattern.rgb, x, uSoftness * durability);
  float worn = wornAt(x, uSoftness * durability);
  metal = mix(mix(pick(uMetal4, layers), uMetal4.z, masks.g), uMetal4.w, masks.b);
  float base = uRoughPerColor ? mix(mix(pick(uRough4, layers), uRough4.z, masks.g), uRough4.w, masks.b) : roughness;
  vec3 color = clamp(mix(mix(pickColor(layers), uColors[2], masks.g), uColors[3], masks.b)
    * mix(uBrightness, 1.0, smoothstep(0.0, 0.01, worn) * (1.0 - band(pattern.a))), 0.0, 1.0);
  paint = albedoLevels(color * dirt.rgb, color, mix(PAINT_LEVELS, METAL_LEVELS, metal));
  rough = min(1.0, base + (1.0 - dirt.a) * uWear * uWear * 0.5);
  kept = 1.0 - worn;`;

const SPRAY = `
  vec3 position = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    position += texture(uPositionMap, vUv + (vec2(i % 3, i / 3) - 1.0) * 0.0006).xyz / 9.0;
  }
  vec4 pattern = project(position, surface, false);
  float durability = pick(uDurability, pattern.rgb);
  float x = exposure * durability;
  vec3 layers = layeredWear(pattern.rgb, x, uSoftness * durability);
  float worn = wornAt(x, uSoftness * durability);
  metal = pick(uMetal4, layers);
  vec3 color = clamp(pickColor(layers) * mix(uBrightness, 1.0, smoothstep(0.0, 0.01, worn) * (1.0 - band(pattern.a))), 0.0, 1.0);
  paint = albedoLevels(color * dirt.rgb, color, mix(PAINT_LEVELS, METAL_LEVELS, metal));
  rough = min(1.0, (uRoughPerColor ? pick(uRough4, layers) : roughness) + (1.0 - dirt.a) * uWear * uWear * 0.5);
  kept = 1.0 - worn;`;

const ANODIZED_END = `
  float bare = max(1.0 - masks.r, worn);
  float bright = mix(uBrightness, 1.0, chrome);
  vec3 color = clamp(clamp(mix(mix(weapon, anodized, masks.r), vec3(0.38, 0.37, 0.35), chrome) * bright, 0.0, 1.0) * bright, 0.0, 1.0);
  paint = albedoLevels(color * mix(dirt.rgb, vec3(1.0), chrome), color, METAL_LEVELS);
  metal = masks.r;
  rough = min(1.0, mix(mix(patternRough, roughness, max(max(masks.g, masks.b), bare)), 0.35, chrome) + (1.0 - luma(dirt.rgb)) * 0.2);
  kept = 1.0 - bare;`;

const ANODIZED = `
  float worn = wornAt(exposure, uSoftness);
  float chrome = smoothstep(0.0, 0.01, worn) * masks.r;
  vec3 anodized = uColors[0];
  float patternRough = roughness;
  ${ANODIZED_END}`;

const MULTICOLOR = `
  vec4 pattern = texture(uPatternMap, place(vUv, uPattern0, uPattern1));
  float durability = mix(mix(pick(uDurability, pattern.rgb), uDurability.z, masks.g), uDurability.w, masks.b);
  float worn = wornAt((exposure + band(pattern.a)) * durability, uSoftness * durability);
  float chrome = smoothstep(0.0, 0.01, worn) * (1.0 - band(pattern.a)) * masks.r;
  vec3 anodized = mix(mix(pickColor(pattern.rgb * masks.r), uColors[2], masks.g), uColors[3], masks.b);
  float q = 1.0 - min(1.0, pattern.a * 2.0);
  float patternRough = pattern.a >= 0.5 ? roughness : q * q * 0.85 + 0.15;
  ${ANODIZED_END}`;

const AIRBRUSH = `
  vec4 pattern = project(texture(uPositionMap, vUv).xyz, surface, true);
  float durability = mix(mix(pick(uDurability, pattern.rgb), uDurability.z, masks.g), uDurability.w, masks.b);
  float worn = wornAt(exposure * durability, uSoftness * durability);
  float chrome = smoothstep(0.0, 0.01, worn) * (1.0 - band(pattern.a)) * masks.r;
  vec3 anodized = mix(mix(pickColor(pattern.rgb), uColors[2], masks.g), uColors[3], masks.b);
  float patternRough = roughness;
  ${ANODIZED_END}`;

const CUSTOM = `
  vec4 pattern = texture(uPatternMap, place(vUv, uPattern0, uPattern1));
  float k = smoothstep(0.0, 0.5, pattern.a);
  float worn = wornAt((exposure + band(pattern.a)) * k, uSoftness * k);
  vec3 color = clamp(pattern.rgb * uBrightness, 0.0, 1.0);
  metal = uPaintMetal * paintMetalMap;
  paint = albedoLevels(color * dirt.rgb, color, mix(PAINT_LEVELS, METAL_LEVELS, metal));
  rough = min(1.0, roughness + (1.0 - dirt.a) * uWear * uWear * 0.5);
  kept = 1.0 - worn;`;

const AGED = `
  float rubbed = smoothstep(0.1, 0.2, wearMap * ao.g * ao.r * ao.r * uWear);
  float cavity = smoothstep(0.0, 0.15, clamp(ao.r * ao.g - uWear * 0.1, 0.0, 1.0) - clamp(grunge.r * grunge.g * grunge.b, 0.0, 1.0) * 0.23 + 0.08);
  vec3 tinted = mix(pattern.rgb, pattern.rgb * uBrightness, max(masks.r, uColorAdjust));
  vec3 aged = mix(mix(mix(uColors[1], uColors[3], sqrt(uWear)), mix(uColors[1], uColors[2], uWear), cavity) * tinted, uColors[0] * luma(tinted), rubbed);
  float dirtLuma = luma(dirt.rgb), dirtWear = (1.0 - dirt.a) * uWear;
  float agedRough = (1.0 - dirtLuma) * uWear * 0.05 + (1.0 - cavity) * 0.15 * uWear + dirtWear * 0.15;
  float agedMetal = mix(mix(1.0, sqrt(cavity * dirt.a * dirtLuma), uWear), 1.0, rubbed);`;

const PATINA = `
  vec4 pattern = texture(uPatternMap, place(vUv, uPattern0, uPattern1));
  ${AGED}
  paint = albedoLevels(aged * dirt.rgb, tinted * uColors[1], METAL_LEVELS);
  rough = clamp(roughness * mix(1.0, 0.9, rubbed) + agedRough, 0.0, 1.0);
  metal = agedMetal;
  kept = masks.r;`;

const GUNSMITH = `
  vec4 pattern = texture(uPatternMap, place(vUv, uPattern0, uPattern1));
  ${AGED}
  float k = smoothstep(0.0, 0.5, pattern.a);
  float x = ((min(ao.a, 1.0 - masks.r) + wearMap * ao.r) * (uWear * 6.0 + 1.0) + band(pattern.a)) * k;
  float worn = wornAt(x, uSoftness * k);
  paint = albedoLevels(mix(tinted, aged, masks.r) * dirt.rgb, mix(tinted, tinted * uColors[1], masks.r),
    mix(PAINT_LEVELS, METAL_LEVELS, mix(uPaintMetal, 1.0, masks.r)));
  float q = 1.0 - min(1.0, pattern.a * 2.0);
  float metalRough = uHasRoughMap || pattern.a >= 0.5 ? roughness : q * q * 0.85 + 0.15;
  rough = clamp(mix(roughness, metalRough, masks.r) * mix(1.0, 0.9, rubbed) + agedRough, 0.0, 1.0);
  metal = mix(uPaintMetal * paintMetalMap, agedMetal, masks.r);
  kept = 1.0 - worn * (1.0 - masks.r);`;

export const STYLES: Record<number, { name: string; glsl: string }> = {
  0: { glsl: SOLID, name: "cor sólida" },
  1: { glsl: HYDRO, name: "hidrográfica" },
  2: { glsl: SPRAY, name: "spray" },
  3: { glsl: ANODIZED, name: "anodizada" },
  4: { glsl: MULTICOLOR, name: "anodizada multicor" },
  5: { glsl: AIRBRUSH, name: "anodizada aerógrafo" },
  6: { glsl: CUSTOM, name: "pintura personalizada" },
  7: { glsl: PATINA, name: "pátina" },
  8: { glsl: GUNSMITH, name: "gunsmith" }
};

export const VERTEX = `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export function fragment(style: number): string {
  return `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outSurface;
uniform sampler2D uPatternMap, uWearMap, uGrungeMap, uAoMap, uMasksMap, uPositionMap, uSurfaceMap, uWeaponMap, uWeaponSurfaceMap, uRoughMap, uMetalMap, uPearlMap;
uniform vec4 uPattern0, uPattern1, uWear0, uWear1, uGrunge0, uGrunge1, uDurability, uRough4, uMetal4;
uniform vec3 uColors[4], uSpray;
uniform float uWear, uSoftness, uBrightness, uRough, uPaintMetal, uColorAdjust;
uniform bool uRoughPerColor, uHasRoughMap;
${HELPERS}
void main() {
  vec3 weapon = texture(uWeaponMap, vUv).rgb;
  vec2 weaponSurface = texture(uWeaponSurfaceMap, vUv).rg;
  vec4 ao = texture(uAoMap, vUv);
  vec4 masks = texture(uMasksMap, vUv);
  vec3 surface = normalize(texture(uSurfaceMap, vUv).xyz * 2.0 - 1.0);
  float wearMap = texture(uWearMap, place(vUv, uWear0, uWear1)).r;
  vec4 grunge = texture(uGrungeMap, place(vUv, uGrunge0, uGrunge1));
  vec4 dirt = mix(vec4(1.0), grunge, pow(1.0 - ao.r, 4.0) * 0.25 + 0.75 * uWear);
  float exposure = (ao.a + wearMap * ao.r) * (uWear * 6.0 + 1.0);
  float roughness = uHasRoughMap ? texture(uRoughMap, vUv).r : uRough;
  float paintMetalMap = texture(uMetalMap, vUv).r;
  vec3 paint = vec3(0.0);
  float kept = 0.0, rough = 0.5, metal = 0.0;
  ${STYLES[style].glsl}
  outColor = vec4(clamp(mix(weapon, paint, kept), 0.0, 1.0), 1.0);
  // glTF packing: G roughness, B metalness; R keeps the pearlescence mask.
  outSurface = vec4(texture(uPearlMap, vUv).r * kept, mix(weaponSurface.r, rough, kept), mix(weaponSurface.g, metal, kept), kept);
}`;
}
