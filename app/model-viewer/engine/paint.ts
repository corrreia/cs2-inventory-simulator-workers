// A weapon skin's two composites: colour, and roughness/metalness/effect mask.
import type * as THREE from "three";
import { composite, type Inputs } from "./composite";
import type { Recipe } from "./recipe";
import type { Textures } from "./textures";

export interface PaintResult {
  color: THREE.Texture;
  surface: THREE.Texture;
  targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  style: string;
  dispose(): void;
}

export const STYLES = [
  "solid color",
  "hydrographic",
  "spray paint",
  "anodized",
  "anodized multicolored",
  "anodized airbrushed",
  "custom paint job",
  "patina",
  "gunsmith"
];

const placed = (kind: string) =>
  `place(g_v${kind}TexCoordXform0_v, g_v${kind}TexCoordXform1_v)`;
const INPUTS: Inputs = {
  input_1: ["vec4", `vec4(vUv, ${placed("Pattern")})`],
  input_2: ["vec4", `vec4(${placed("Wear")}, ${placed("Grunge")})`],
  input_3: [
    "vec2",
    `g_bOverlayUsesPatternUVs_v == 0 ? vUv : g_bOverlayUsesUniqueUVs_v != 0 ? ${placed("Overlay")} : ${placed("Pattern")}`
  ]
};

export async function paint(
  renderer: THREE.WebGLRenderer,
  textures: Textures,
  recipe: Recipe,
  size: number,
  reuse?: PaintResult
): Promise<PaintResult> {
  const shader = "csgo_customweapon";
  const passes = await Promise.allSettled([
    composite(
      renderer,
      textures,
      shader,
      INPUTS,
      {
        finish: "  result.a = 1.0;",
        fixed: { bRoughnessMode: 0 },
        params: recipe.color
      },
      size,
      reuse?.targets[0]
    ),
    composite(
      renderer,
      textures,
      shader,
      INPUTS,
      {
        // Undoes the sRGB encoding and packs like glTF: G roughness,
        // B metalness, with the effects' mask in R.
        finish:
          "  result = vec4(toGamma(result.z), toGamma(result.x), toGamma(result.y), 1.0);",
        fixed: { bRoughnessMode: 1 },
        params: recipe.metalness
      },
      size,
      reuse?.targets[1]
    )
  ]);
  const [color, surface] = passes.map((pass) => {
    if (pass.status === "fulfilled") {
      return pass.value;
    }
    if (reuse === undefined) {
      passes.forEach(
        (other) => other.status === "fulfilled" && other.value.dispose()
      );
    }
    throw pass.reason;
  });
  return {
    color: color.texture,
    dispose() {
      color.dispose();
      surface.dispose();
    },
    style: STYLES[Number(recipe.color.F_PAINT_STYLE ?? 0)],
    surface: surface.texture,
    targets: [color, surface]
  };
}
