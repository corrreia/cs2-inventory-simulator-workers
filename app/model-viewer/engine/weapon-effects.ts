// The angle-dependent effects of the game's weapon shader (csgo_weapon):
// pearlescence, glitter and iridescence, gated by the composite's mask.
// Adapted from ChainSkins/cs2-3d-viewer (src/lib/materials/weapon.ts), MIT
// License, Copyright (c) 2026 ChainSkins. See ORIGEM-DAS-FORMULAS.md and LICENSE-cs2-3d-viewer.txt.
import * as THREE from "three";
import type { Params } from "./recipe";
import type { Textures } from "./textures";

const PEARLESCENCE = `
{
  // The hue turns as the surface tilts away from the viewer.
  float angle = uPearl * (1.0 - dot(normalize(vViewPosition), normal)) * effectMask;
  vec3 c = diffuseColor.rgb, axis = vec3(0.57735);
  float high = max(c.r, max(c.g, c.b));
  float saturation = high == 0.0 ? 0.0 : (high - min(c.r, min(c.g, c.b))) / high;
  vec3 turned = c * cos(angle) + cross(axis, c) * sin(angle) + axis * dot(axis, c) * (1.0 - cos(angle));
  diffuseColor.rgb = mix(vec3(dot(c, LUMA)), turned, pow(saturation, 0.125));
}`;

const GLITTER = `
float glitterAmount = effectMask * min(1.0, uGlitter.y);
if (glitterAmount > 0.0) {
  vec3 view = normalize(vViewPosition);
  vec4 flake = texelFetch(uGlitterNormal, ivec2(fract(vMapUv * 1.75 * uGlitter.x) * vec2(textureSize(uGlitterNormal, 0))), 0);
  vec3 tilt = normalize(flake.xyz * 2.0 - 1.0);
  tilt *= tilt.z;
  vec3 flakeNormal = normal;
  #ifdef USE_NORMALMAP_TANGENTSPACE
    flakeNormal = normalize(normal + tbn * vec3(tilt.xy, 0.0));
  #endif
  vec3 wave = sin(reflect(view, flakeNormal) * mix(12.0, 5.6, uGlitter.z));
  float threshold = mix(0.99, 0.8, uGlitter.z), gain = 1.0 / (1.0 - threshold);
  vec3 peaks = max(vec3(0.0), wave - threshold) * gain;
  vec3 troughs = max(vec3(0.0), -wave - threshold) * gain;
  vec3 spark = vec3(pow(dot(clamp(-wave, 0.0, 1.0), LUMA), 4.0))
    + vec3(dot(clamp(0.15 - wave, 0.0, 1.0), LUMA) * max(0.0, uGlitter.w))
    + (peaks + pow(peaks.yzx + troughs * max(0.0, -uGlitter.w), vec3(4.0 - 3.5 * max(0.0, uGlitter.z)))) * 4.0 * max(0.0, 1.0 - uGlitter.w);
  glitter = (spark * 0.05 + spark * normalize(max(vec3(0.0003), diffuseColor.rgb)) * 1.06 * 0.95)
    * flake.a * max(0.0, dot(view, normal)) * uGlitter.y * effectMask;
  float k = glitterAmount * flake.a * abs(1.0 - tilt.z);
  diffuseColor.rgb *= mix(1.0 + k * 2.5, 1.0, smoothstep(0.0, 0.8, dot(diffuseColor.rgb, LUMA)));
  roughnessFactor *= 1.0 - k * 0.25;
  metalnessFactor = max(metalnessFactor, k * 0.5 * glitterAmount);
}`;

const IRIDESCENCE = `
{
  vec3 view = normalize(vViewPosition);
  float turn = fract((dot(view, normalize(vNormal)) + dot(view, uLightDirection)) * uIridescence.x + uIridescence.z);
  vec3 hue = clamp(abs(fract(turn + vec3(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  float amount = uIridescence.y * effectMask;
  material.specularColor = iridescent(material.specularColor, hue, amount);
  material.diffuseColor = iridescent(material.diffuseColor, hue, amount);
  material.specularColorBlended = iridescent(material.specularColorBlended, hue, amount);
}`;

/** Whether the recipe turns on any effect, and the uniforms they need. */
export async function applyWeaponEffects(
  material: THREE.MeshStandardMaterial,
  params: Params,
  textures: Textures,
  lightDirection: THREE.Vector3,
  /** The channel of the surface texture that says where the effects show. */
  mask: "r" | "b" | "none" = "r"
) {
  const number = (name: string, fallback: number) =>
    typeof params[name] === "number" ? (params[name] as number) : fallback;
  const pearl = number("g_flPearlescentScale", 0);
  const glitterPath = params.g_tGlitterNormal;
  const intensity =
    number("F_GLITTER", 0) !== 0 && typeof glitterPath === "string"
      ? number("g_fGlitterIntensity", 0)
      : 0;
  const strength =
    number("F_IRIDESCENCE", 0) !== 0
      ? number("g_flIridescentStrength", 0.75)
      : 0;
  const key = [pearl !== 0, intensity > 0, strength > 0].join();
  const uniforms: Record<string, THREE.IUniform> = {
    uGlitter: {
      value: new THREE.Vector4(
        number("g_fGlitterScale", 10) * number("g_flUvScale1", 1),
        intensity,
        number("g_fGlitterRainbowSpread", 0),
        number("g_fGlitterRainbowBalance", 0.25)
      )
    },
    uGlitterNormal: {
      value:
        intensity > 0 ? await textures.load(String(glitterPath), false) : null
    },
    uIridescence: {
      value: new THREE.Vector3(
        number("g_flIridescentScale", 2),
        strength,
        number("g_flIridescentHueShift", 0.5)
      )
    },
    uLightDirection: { value: lightDirection },
    uPearl: { value: pearl }
  };
  // Repainting changes the values, not the program that already has them.
  const known = material.userData.effects as typeof uniforms | undefined;
  if (known) {
    for (const [name, { value }] of Object.entries(uniforms)) {
      known[name].value = value;
    }
    return;
  }
  material.userData.effects = uniforms;
  // A painted weapon's surface is ready to use; a charm's still needs reading.
  const compile =
    mask === "r" ? undefined : material.onBeforeCompile.bind(material);
  const before = mask === "r" ? "painted" : material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${before}:${mask}:${key}`;
  material.onBeforeCompile = (shader, renderer) => {
    compile?.(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uPearl;
uniform vec4 uGlitter;
uniform vec3 uIridescence, uLightDirection;
uniform highp sampler2D uGlitterNormal;
const vec3 LUMA = vec3(0.2125, 0.7154, 0.0721);
vec3 glitter = vec3(0.0);
vec3 iridescent(vec3 specular, vec3 hue, float amount) {
  float level = dot(specular, LUMA);
  vec3 tint = normalize(max(hue, vec3(0.001)));
  return clamp(mix(specular, tint * min(level / dot(tint, LUMA), 3.0 * level), amount), 0.0, 1.0);
}`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
float effectMask = ${mask === "none" ? "1.0" : `texture2D(roughnessMap, vRoughnessMapUv).${mask}`};
${pearl !== 0 ? PEARLESCENCE : ""}
${intensity > 0 ? GLITTER : ""}`
      )
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += glitter * 0.8;"
      )
      .replace(
        "#include <lights_physical_fragment>",
        `#include <lights_physical_fragment>
${strength > 0 ? IRIDESCENCE : ""}`
      );
  };
}
