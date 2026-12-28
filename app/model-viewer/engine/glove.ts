// A glove skin: the game's csgo_customglove run once per texture its recipe
// generates, for each hand, and a cloth-aware material to show them.
import * as THREE from "three";
import { composite, type Inputs } from "./composite";
import type { Params, Recipe } from "./recipe";
import type { Textures } from "./textures";

export interface GloveResult {
  material: THREE.MeshPhysicalMaterial;
  targets: Record<string, THREE.WebGLRenderTarget>;
  dispose(): void;
}

// The shader blends four sets of layers with one texture each: more than the
// 16 WebGL allows, so each set goes into one array.
const ARRAYS = [
  "g_tDetail",
  "g_tDetailNormal",
  "g_tDamageNormal",
  "g_tGrunge",
  // The newer gloves' layers.
  "g_tDamage",
  "g_tGrime",
  "g_tSubstrate",
  "g_tSubstrateNormal",
  "g_tSubstrateProperties",
  "g_tSurface",
  "g_tSurfaceNormal",
  "g_tSurfaceProperties"
];

// The game packs its outputs in sRGB; these undo it.
const FINISH: Record<string, string> = {
  g_tAmbientOcclusion: "  result = vec4(toGamma(result.x));",
  g_tColor: "  result.a = 1.0;",
  // G metalness, B cloth.
  g_tMetalness: "  result = vec4(vec3(toGamma(result.z)), toGamma(result.y));",
  // Octahedral normal in RG, roughness in B.
  g_tNormal: `  vec3 packed_n = vec3(toGamma(result.x), toGamma(result.y), toGamma(result.z));
  vec3 n = vec3(packed_n.x + packed_n.y - 1.0, packed_n.x - packed_n.y, 0.0);
  n.z = 1.0 - abs(n.x) - abs(n.y);
  result = vec4(normalize(n) * 0.5 + 0.5, packed_n.z);`
};

export async function paintGlove(
  renderer: THREE.WebGLRenderer,
  textures: Textures,
  recipe: Recipe,
  /** The mesh whose UVs run from -1 to 0: the shader mirrors its pattern. */
  mirrored: boolean,
  size: number,
  reuse?: GloveResult
): Promise<GloveResult> {
  const u = mirrored ? "vUv.x - 1.0" : "vUv.x";
  const uv = `vec2(${u}, vUv.y)`;
  const layers = (a: number, b: number) =>
    `vec4(${uv} * g_vUvScale${a}_v + g_vUvOffset${a}_v, ${uv} * g_vUvScale${b}_v + g_vUvOffset${b}_v)`;
  const placed = (name: string) =>
    `placeAt(${uv}, g_v${name}TexCoordXform0_v, g_v${name}TexCoordXform1_v)`;
  const inputs: Inputs = {
    input_0: ["vec4", `vec4(${uv}, ${uv})`],
    // Only the newer gloves read the rest.
    input_1: [
      "vec4",
      `vec4(placeAt(g_bFlipFixup_v != 0 ? ${uv} * vec2(-1.0, 1.0) : ${uv}, g_vPatternTexCoordXform0_v, g_vPatternTexCoordXform1_v), g_fPatternNormalDistortion_v * g_vPatternTexCoordScale_v)`
    ],
    input_2: ["vec4", layers(1, 2)],
    input_3: ["vec4", layers(3, 4)],
    input_4: ["vec4", `vec4(${placed("Damage")}, ${placed("Grime")})`],
    input_5: ["vec3", "vec3(0.0, 0.0, 1.0)"],
    input_6: ["vec4", "vec4(1.0, 0.0, 0.0, 1.0)"]
  };
  const targets: Record<string, THREE.WebGLRenderTarget> = {};
  try {
    for (const [name, finish] of Object.entries(FINISH)) {
      targets[name] = await composite(
        renderer,
        textures,
        "csgo_customglove",
        inputs,
        { arrays: ARRAYS, finish, params: recipe.textures[name] as Params },
        size,
        reuse?.targets[name]
      );
    }
  } catch (error) {
    if (reuse === undefined) {
      Object.values(targets).forEach((target) => target.dispose());
    }
    throw error;
  }
  if (reuse) {
    return reuse;
  }
  const sheen = Number(
    recipe.material.g_flSheenScale ??
      recipe.textures.g_tColor.g_flSheenScale ??
      0.667
  );
  const cloth = targets.g_tMetalness.texture;
  const material = new THREE.MeshPhysicalMaterial({
    aoMap: targets.g_tAmbientOcclusion.texture,
    map: targets.g_tColor.texture,
    metalness: 1,
    metalnessMap: cloth,
    normalMap: targets.g_tNormal.texture,
    roughness: 1,
    sheen: 1,
    sheenColor: new THREE.Color().setScalar(Math.min(1, sheen * 0.5)),
    sheenColorMap: cloth,
    sheenRoughness: 0.6
  });
  material.customProgramCacheKey = () => "glove";
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <roughnessmap_fragment>",
        "float roughnessFactor = roughness * texture2D(normalMap, vNormalMapUv).a;"
      )
      .replace(
        "#include <metalnessmap_fragment>",
        "float metalnessFactor = metalness * texture2D(metalnessMap, vMetalnessMapUv).a;"
      );
  };
  return {
    dispose() {
      Object.values(targets).forEach((target) => target.dispose());
      material.dispose();
    },
    material,
    targets
  };
}
