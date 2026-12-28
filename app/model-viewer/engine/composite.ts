// Runs the game's texture compositors (csgo_customweapon, csgo_customglove):
// the variant a skin needs, converted to WebGL by extrair-shaders, with the
// parameters its recipe resolved.
import * as THREE from "three";
import { evaluate, type Operand } from "./expression";
import { fetchJson, files } from "./files";
import type { Params, Value } from "./recipe";
import type { Textures } from "./textures";

interface Parameter {
  type: string;
  floats: number[] | null;
  ints: number[] | null;
  srgb: boolean;
  expression: string | null;
}
interface Variant {
  fragment: string;
  parameters: Record<string, Parameter>;
  vertexParameters: Record<string, Parameter>;
}
export interface Shader {
  features: string[];
  combos: { name: string; min: number; stride: number }[];
}

const cache = new Map<string, Promise<unknown>>();
function load<T>(name: string): Promise<T> {
  const cached =
    cache.get(name) ??
    fetchJson(`${files.shaders}/${name}.json`).catch((error) => {
      cache.delete(name);
      throw error;
    });
  cache.set(name, cached);
  return cached as Promise<T>;
}

/** The variant's number: each combo it turns on adds its stride. */
export function variantId(shader: Shader, params: Params): number {
  return shader.combos.reduce((id, { name, min, stride }) => {
    const value = Number(params[name.replace(/^S_/, "F_")] ?? min);
    return id + (value - min) * stride;
  }, 0);
}

const VERTEX = `
in vec3 position;
in vec2 uv;
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const materials = new Map<string, THREE.RawShaderMaterial>();
const neutral = new Map<string, THREE.DataTexture>();
function fallback(rgba: number[]): THREE.DataTexture {
  const key = rgba.join();
  const texture =
    neutral.get(key) ?? new THREE.DataTexture(new Uint8Array(rgba), 1, 1);
  texture.needsUpdate = !neutral.has(key);
  neutral.set(key, texture);
  return texture;
}

/** Frees what every item shares; whatever is used again is uploaded again. */
export function releaseShared() {
  for (const material of materials.values()) {
    material.dispose();
    // They would otherwise keep the last item's textures in memory.
    material.uniforms = {};
  }
  neutral.forEach((texture) => texture.dispose());
}

const WRAPPING: Record<number, THREE.Wrapping> = {
  1: THREE.MirroredRepeatWrapping,
  2: THREE.ClampToEdgeWrapping,
  3: THREE.ClampToEdgeWrapping,
  4: THREE.MirroredRepeatWrapping
};

const vector = (value: Operand, length: number) => {
  const values = [value].flat();
  return Array.from({ length }, (_, i) => values[i] ?? 0);
};

function uniform(type: string, value: Operand): unknown {
  const values = vector(value, 4);
  switch (type) {
    case "ivec2":
    case "ivec3":
    case "ivec4":
      return values.slice(0, Number(type.slice(-1)));
    case "vec2":
      return new THREE.Vector2(...values.slice(0, 2));
    case "vec3":
      return new THREE.Vector3(...values.slice(0, 3));
    case "vec4":
      return new THREE.Vector4(...values);
    case "mat4":
      return vector(value, 16);
    default:
      return values[0];
  }
}

/** Copies textures of any size into the layers of one array. */
function pack(
  renderer: THREE.WebGLRenderer,
  textures: Textures,
  layers: THREE.Texture[]
) {
  const key = layers.map((layer) => layer.uuid).join();
  const cached = textures.arrays.get(key);
  if (cached) {
    return cached;
  }
  const side = Math.max(
    ...layers.map((layer) => (layer.image as { width: number }).width)
  );
  const array = new THREE.WebGLArrayRenderTarget(side, side, layers.length, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    type: THREE.HalfFloatType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping
  });
  array.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const material = new THREE.RawShaderMaterial({
    depthTest: false,
    depthWrite: false,
    fragmentShader: `precision highp float;
uniform sampler2D layer;
in vec2 vUv;
out vec4 result;
void main() { result = texture(layer, vUv); }`,
    glslVersion: THREE.GLSL3,
    uniforms: { layer: { value: null } },
    vertexShader: VERTEX
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  layers.forEach((layer, index) => {
    material.uniforms.layer.value = layer;
    renderer.setRenderTarget(array, index);
    renderer.render(quad, new THREE.Camera());
  });
  renderer.setRenderTarget(previous);
  quad.geometry.dispose();
  material.dispose();
  textures.arrays.set(key, array);
  return array;
}

export interface Pass {
  params: Params;
  /** Uniforms the caller sets itself (which output to write, say). */
  fixed?: Record<string, number>;
  /** Prefixes of numbered textures (g_tDetail1…4) to pack into one array. */
  arrays?: string[];
  /** GLSL run after the game's main, with its result in `result`. */
  finish: string;
}

/** What the game's vertex shaders pass on: placed copies of the UVs. */
export type Inputs = Record<string, [type: string, glsl: string]>;

export async function composite(
  renderer: THREE.WebGLRenderer,
  textures: Textures,
  name: string,
  inputs: Inputs,
  { params, arrays = [], fixed = {}, finish }: Pass,
  size: number,
  /** Painted again in place, so materials that show it keep working. */
  reuse?: THREE.WebGLRenderTarget
): Promise<THREE.WebGLRenderTarget> {
  const shader = await load<Shader>(name);
  const variant = await load<Variant>(`${name}_${variantId(shader, params)}`);
  const known = { ...variant.vertexParameters, ...variant.parameters };
  const averages: Record<string, number[]> = {};
  for (const { expression } of Object.values(known)) {
    for (const [, key] of expression?.matchAll(
      /TextureAverageColor\((\w+)\)/g
    ) ?? []) {
      const path = params[key];
      averages[`average ${key}`] ??=
        typeof path === "string" && path !== ""
          ? await textures.average(path)
          : [1, 1, 1];
    }
  }
  const raw = (key: string): Operand => {
    if (key in averages) {
      return averages[key];
    }
    const value: Value | undefined = params[key];
    if (typeof value === "number" || Array.isArray(value)) {
      return value;
    }
    const { floats, ints, type } = known[key] ?? {};
    const values = (/Int|Bool/.test(type ?? "") ? ints : floats) ?? [0];
    const length = Number(/\d$/.exec(type ?? "")?.[0] ?? 1);
    return length === 1 ? values[0] : values.slice(0, length);
  };
  const feature = (index: number) =>
    Number(params[shader.features[index]] ?? 0);
  const resolve = (key: string) => {
    const expression = known[key]?.expression;
    return expression ? evaluate(expression, raw, feature) : raw(key);
  };

  const uniforms: Record<string, THREE.IUniform> = {};
  const placements = Object.keys(variant.vertexParameters).filter((key) =>
    /Xform\d$|^g_b|^g_vUv|TexCoordScale$|Distortion$/.test(key)
  );
  const placementType = (key: string) =>
    /Xform\d$/.test(key)
      ? "vec4"
      : key.startsWith("g_b")
        ? "int"
        : key.startsWith("g_f")
          ? "float"
          : "vec2";
  for (const key of placements) {
    uniforms[key] = {
      value: uniform(placementType(key), resolve(key))
    };
  }
  const declared = [
    ...variant.fragment.matchAll(/^uniform (?:highp )?(\w+) (\w+);$/gm)
  ];
  await Promise.all(
    declared.map(async ([, type, key]) => {
      if (type !== "sampler2D") {
        uniforms[key] = { value: uniform(type, fixed[key] ?? resolve(key)) };
        return;
      }
      const path = params[key];
      // The compositors only use this one's alpha, and only when negative.
      const unused = key === "g_tGlitterNormal";
      if (typeof path !== "string" || path === "" || unused) {
        const mask = /Mask|Overlay|PaintMetalness|Glitter/.test(key);
        uniforms[key] = {
          value: fallback(
            /Normal/.test(key) && !unused
              ? [128, 128, 255, 255]
              : mask
                ? [0, 0, 0, 0]
                : [255, 255, 255, 255]
          )
        };
        return;
      }
      const texture = await textures.load(path, known[key]?.srgb ?? false);
      if (key === "g_tPattern") {
        const wrap = (axis: string) =>
          WRAPPING[Number(params[`g_nPatternTexture${axis}Sampling`] ?? 0)] ??
          THREE.RepeatWrapping;
        texture.wrapS = wrap("Horizontal");
        texture.wrapT = wrap("Vertical");
        texture.needsUpdate = true;
      } else if (/ColorRamp/.test(key)) {
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.needsUpdate = true;
      }
      uniforms[key] = { value: texture };
    })
  );

  let source = variant.fragment;
  for (const prefix of arrays) {
    const names = Object.keys(uniforms)
      .filter((key) => new RegExp(`^${prefix}\\d$`).test(key))
      .sort();
    if (names.length === 0) {
      continue;
    }
    const array = pack(
      renderer,
      textures,
      names.map((key) => uniforms[key].value as THREE.Texture)
    );
    names.forEach((key, layer) => {
      delete uniforms[key];
      source = source
        .replace(
          new RegExp(`^uniform highp sampler2D ${key};$`, "m"),
          layer === 0
            ? `uniform highp sampler2DArray ${prefix}_layers;
vec4 ${prefix}_at(float layer, vec2 uv) { return texture(${prefix}_layers, vec3(uv, layer)); }
vec4 ${prefix}_grad(float layer, vec2 uv, vec2 dx, vec2 dy) { return textureGrad(${prefix}_layers, vec3(uv, layer), dx, dy); }`
            : ""
        )
        .replaceAll(`texture(${key},`, `${prefix}_at(${layer}.0,`)
        .replaceAll(`textureGrad(${key},`, `${prefix}_grad(${layer}.0,`);
    });
    uniforms[`${prefix}_layers`] = { value: array.texture };
  }
  const fragment = source
    .replace(/^in \w+ (input_\d+);$/gm, (_, input: string) => {
      const [type] = inputs[input] ?? [];
      if (!type) {
        throw new Error(`${name}: unknown input ${input}`);
      }
      return `${type} ${input};`;
    })
    .replace(/^layout\(location = \d+\) out vec4 output_0;$/m, "vec4 output_0;")
    .replace("void main()", "void gameMain()");
  const used = Object.entries(inputs).filter(([input]) =>
    fragment.includes(input)
  );
  const fragmentShader = `precision highp float;
precision highp int;
#define saturate(x) clamp(x, 0.0, 1.0)
#define dFdxFine dFdx
#define dFdyFine dFdy
in vec2 vUv;
layout(location = 0) out vec4 result;
${placements.map((key) => `uniform ${placementType(key)} ${key}_v;`).join("\n")}
vec2 placeAt(vec2 uv, vec4 x, vec4 y) { return vec2(dot(uv, x.xy) + x.w, dot(uv, y.xy) + y.w); }
vec2 place(vec4 x, vec4 y) { return placeAt(vUv, x, y); }
${fragment}
float toGamma(float x) { return x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1.0 / 2.4) - 0.055; }
void main() {
${used.map(([input, [, glsl]]) => `  ${input} = ${glsl};`).join("\n")}
  gameMain();
  result = output_0;
  // The game writes to 8 bits; half floats would keep a NaN and spread it.
  result = clamp(mix(result, vec4(0.0), greaterThan(floatBitsToUint(result) & uvec4(0x7fffffffu), uvec4(0x7f800000u))), 0.0, 1.0);
${finish}
}`;
  const values: Record<string, THREE.IUniform> = Object.fromEntries(
    Object.entries(uniforms).flatMap(([key, value]) =>
      placements.includes(key)
        ? [
            [key, value],
            [`${key}_v`, value]
          ]
        : [[key, value]]
    )
  );
  // Kept: a variant's program takes long to compile and little to keep.
  const material =
    materials.get(fragmentShader) ??
    new THREE.RawShaderMaterial({
      depthTest: false,
      depthWrite: false,
      fragmentShader,
      glslVersion: THREE.GLSL3,
      uniforms: {},
      vertexShader: VERTEX
    });
  materials.set(fragmentShader, material);
  for (const [key, { value }] of Object.entries(values)) {
    (material.uniforms[key] ??= { value }).value = value;
  }
  const target =
    reuse ??
    new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping
    });
  target.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  // three.js only logs a shader that doesn't compile, and only the first time.
  const { onShaderError } = renderer.debug;
  let failure: string | undefined;
  renderer.debug.onShaderError = (gl, program, _, compiled) => {
    failure =
      gl.getShaderInfoLog(compiled) ||
      gl.getProgramInfoLog(program) ||
      "unknown error";
  };
  try {
    renderer.setRenderTarget(target);
    renderer.render(quad, new THREE.Camera());
  } finally {
    renderer.debug.onShaderError = onShaderError;
    renderer.setRenderTarget(previous);
    quad.geometry.dispose();
  }
  if (failure !== undefined) {
    materials.delete(fragmentShader);
    material.dispose();
    if (reuse === undefined) {
      target.dispose();
    }
    throw new Error(`${name}: ${failure}`);
  }
  return target;
}
