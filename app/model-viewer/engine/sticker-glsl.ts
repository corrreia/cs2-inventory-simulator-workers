// The sticker layer of the game's weapon shaders (csgo_weapon_sticker, and
// csgo_weapon with F_STICKERS), rewritten for three.js from the installed
// shaders. Its structure (one array of textures, per-sticker uniforms) follows
// ChainSkins/cs2-3d-viewer (src/lib/materials/sticker-glsl.ts), MIT License,
// Copyright (c) 2026 ChainSkins. See ORIGEM-DAS-FORMULAS.md.

export const MAX_STICKERS = 5;

export const STICKER_GLSL = `
#define MAX_STICKERS ${MAX_STICKERS}
uniform highp sampler2DArray uStickerTextures;
uniform int uStickerCount;
// Layers: colour, normal, effect mask, spectrum; glitter normals, scratches.
uniform ivec4 uStickerLayers[MAX_STICKERS];
uniform ivec2 uStickerMoreLayers[MAX_STICKERS];
// Offset, scale and rotation over the weapon's sticker coordinates.
uniform vec4 uStickerPlace[MAX_STICKERS];
// Metallic, holographic, glitter, paper backing.
uniform bvec4 uStickerKind[MAX_STICKERS];
// Fitted colours, tint multiplied first, keeps its roughness, clamped spectrum.
uniform bvec4 uStickerRules[MAX_STICKERS];
uniform bvec2 uStickerMoreRules[MAX_STICKERS]; // foil from the glitter mask, glows
uniform vec4 uStickerTint[MAX_STICKERS]; // colour, how much it replaces
uniform vec3 uStickerBoost[MAX_STICKERS]; // colour, effects, glitter scale
uniform vec4 uStickerWear[MAX_STICKERS]; // alpha bias, edge bias, scratches, wear
uniform int uStickerActive;

struct Sticker {
  vec3 color;
  float alpha;
  float roughness;
  float metalness;
  vec3 glow;
  vec3 normal;
};
const vec3 STICKER_LUMA = vec3(0.2125, 0.7154, 0.0721);
const vec3 LEVELS = vec3(0.045, 0.736968, 0.85);
const vec3 LEVELS_METAL = vec3(0.45, 0.736968, 0.92);
const vec3 LEVELS_DARK_METAL = vec3(0.1, 0.736968, 0.92);
const vec3 LEVELS_HOLO = vec3(0.05, 0.62149, 0.85);

float stickerLuma(vec3 c) { return dot(clamp(c, 0.0, 1.0), STICKER_LUMA); }
float highest(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec3 stickerLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
/** A frame along the sticker, from derivatives taken outside any branch. */
mat3 stickerFrame(vec3 dx, vec3 dy, vec2 uvDx, vec2 uvDy, vec3 n) {
  vec3 a = cross(dy, n), b = cross(n, dx);
  vec3 t = a * uvDx.x + b * uvDy.x, bt = a * uvDx.y + b * uvDy.y;
  float s = inversesqrt(max(max(dot(t, t), dot(bt, bt)), 1e-20));
  return mat3(t * s, bt * s, n);
}
/** The colour's own direction, with its brightness kept inside the levels. */
vec3 fitted(vec3 direction, float bright, float luma, vec3 levels, float low, float boost, float extra) {
  vec3 n = normalize(max(vec3(0.0003), direction)) * 1.06;
  vec3 c = max(n * low * 1.732 / length(n) / dot(n, STICKER_LUMA),
    n * mix(levels.x, levels.z, clamp(pow(bright * boost, levels.y), 0.0, 1.0)));
  return mix(vec3(low), mix(c, min(vec3(levels.z), c + luma * extra), max(0.0, boost - 1.0) / 63.0),
    pow(smoothstep(0.0003, low, luma), 0.5));
}
vec3 stickerSpark(vec3 view, vec3 n) {
  vec3 wave = sin(reflect(view, n) * 12.0);
  vec3 peaks = max(vec3(0.0), wave - 0.99) * 100.0;
  return vec3(pow(dot(clamp(-wave, 0.0, 1.0), STICKER_LUMA), 4.0))
    + vec3(dot(clamp(0.15 - wave, 0.0, 1.0), STICKER_LUMA) * 0.25)
    + (peaks + pow(peaks.yzx, vec3(4.0))) * 3.0;
}
#define STICKER_TEXTURE(layer) textureGrad(uStickerTextures, vec3(uv, float(layer)), uvDx, uvDy)

/** One sticker at uv (0 to 1 across it); view and n in the same space. */
Sticker sticker(int i, vec2 uv, vec2 uvDx, vec2 uvDy, float cavity, vec3 view, vec3 n, vec3 facing, mat3 frame) {
  Sticker s;
  bool metallic = uStickerKind[i].x, paper = uStickerKind[i].w;
  bool fit = uStickerRules[i].x, tintFirst = uStickerRules[i].y;
  vec3 tint = uStickerTint[i].rgb;
  float replaced = uStickerTint[i].a, boost = uStickerBoost[i].x, sfxBoost = uStickerBoost[i].y;
  uv = clamp(uv, 0.0, 1.0);
  vec4 texel = STICKER_TEXTURE(uStickerLayers[i].x);
  vec3 c = stickerLinear(texel.rgb);
  float alpha = clamp(texel.a * 12.75, 0.0, 1.0);
  vec4 surface = uStickerLayers[i].y < 0 ? vec4(0.5, 0.5, 1.0, 0.1) : STICKER_TEXTURE(uStickerLayers[i].y);
  vec3 bump = surface.xyz * 2.0 - 1.0;
  s.normal = normalize(n + frame * vec3(bump.xy, 0.0) * alpha * 2.0);
  s.roughness = surface.a;
  s.glow = vec3(0.0);
  float metal = float(metallic);
  float flakes = uStickerLayers[i].z < 0 ? 0.0 : 1.0 - STICKER_TEXTURE(uStickerLayers[i].z).a;

  if (uStickerKind[i].z && flakes > 0.0) {
    // Two layers of flakes, half a tile apart.
    float tiles = uStickerBoost[i].z * 1.75;
    vec2 dx = uvDx * tiles, dy = uvDy * tiles;
    float layer = float(uStickerMoreLayers[i].x);
    vec4 first = textureGrad(uStickerTextures, vec3(fract(uv * tiles), layer), dx, dy);
    vec4 second = textureGrad(uStickerTextures, vec3(fract((uv + 0.5) * tiles), layer), dx, dy);
    vec3 a = normalize(first.xyz * 2.0 - 1.0), b = normalize(second.xyz * 2.0 - 1.0);
    a *= a.z;
    vec3 base = fit ? fitted(c, highest(c), stickerLuma(c), LEVELS, LEVELS.x, 1.0, 1.0) : c;
    s.glow = max(stickerSpark(view, normalize(frame * a)) * first.a,
      stickerSpark(view, normalize(frame * b)) * second.a) * base * sfxBoost * flakes;
    float far = clamp(1.0 - min(max(dx.x, dy.x), max(dx.y, dy.y)) * 40.0, 0.0, 1.0);
    s.normal = normalize(s.normal + frame * vec3(a.xy + b.xy * second.a, 0.0) * 0.04 * flakes * far);
    metal = max(metal, flakes * 0.5);
  }
  if (uStickerMoreRules[i].x) {
    metal = max(metal, flakes);
  }

  if (fit) {
    vec3 by = mix(vec3(1.0), tint, metal);
    float grey = replaced * metal;
    vec3 source = c, direction;
    if (tintFirst) {
      source = clamp(mix(c, vec3(dot(c, STICKER_LUMA)), grey) * by, 0.0, 1.0);
      direction = source;
    } else {
      direction = mix(by * c, by, grey);
    }
    float luma = stickerLuma(source * boost);
    vec3 levels = mix(LEVELS, mix(LEVELS_METAL, LEVELS_DARK_METAL, smoothstep(0.55, 0.0156, luma)), metal);
    c = fitted(direction, highest(source), luma, levels, mix(LEVELS.x, LEVELS_DARK_METAL.x, metal), boost, 1.0);
  } else if (metallic) {
    c = mix(c, vec3(dot(c, STICKER_LUMA)), replaced) * tint * (tintFirst ? boost : 1.0);
  }
  if (uStickerMoreRules[i].y) {
    s.glow += c * 0.35;
  }

  if (uStickerKind[i].y) {
    vec3 mask = STICKER_TEXTURE(uStickerLayers[i].z).xyz;
    if (mask.x > 0.0) {
      // The spectrum slides with the angle it is seen from.
      vec2 at = vec2(mask.y + dot(view, facing) - view.z, mask.z);
      at = vec2(fract(at.x), uStickerRules[i].w ? clamp(at.y, 0.004, 0.996) : fract(at.y));
      vec3 light = stickerLinear(textureLod(uStickerTextures, vec3(at, float(uStickerLayers[i].w)), 0.0).rgb);
      vec3 holo = fitted(light, highest(light), stickerLuma(light * sfxBoost), LEVELS_HOLO, LEVELS_HOLO.x, sfxBoost, sfxBoost);
      c = mix(c, holo, mask.x);
      metal *= 1.0 - mask.x;
    }
  }

  float wear = uStickerWear[i].w;
  if (wear > 0.0) {
    vec2 bias = uStickerWear[i].xy;
    float scratch = 1.0 - min(uStickerWear[i].z, STICKER_TEXTURE(uStickerMoreLayers[i].y).r);
    scratch = mix(scratch, scratch * 0.5, wear);
    float worn = clamp(mix(wear, wear + 2.0 * (cavity - 0.5) * smoothstep(1.0, 0.85, wear), wear), 0.0, 1.0);
    float band = paper ? 0.5 : (bias.y * (bias.y > 0.0 ? 0.5 : 0.25) + 0.5) * 0.5;
    float gone = clamp(worn - pow(clamp((texel.a - 0.07843) * 1.0851, 0.0, 1.0), bias.x * bias.x), 0.0, 1.0);
    if (paper) {
      float edge = clamp(gone * 2.0, 0.0, 1.0) + bias.y * worn;
      c = mix(vec3(mix(0.7, 0.2 + 0.4 * scratch, worn)), c, smoothstep(edge, edge + 0.1, scratch));
    }
    if (!metallic && !uStickerRules[i].z) {
      s.roughness = mix(s.roughness, 0.8, step(scratch, smoothstep(0.0, 0.35, worn)));
    }
    float edge = clamp(gone * (1.0 + band) - band, 0.0, 1.0);
    c = mix(c, c * scratch, worn * 0.3);
    alpha *= smoothstep(edge, edge + 0.1, scratch);
  }
  s.color = clamp(c, 0.0, 1.0);
  s.alpha = alpha;
  s.metalness = metal;
  return s;
}`;
