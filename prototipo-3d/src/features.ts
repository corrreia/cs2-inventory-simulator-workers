import type { Recipe } from "./recipe";

/** What a skin asks for and this prototype does not draw yet. */
const MISSING: Record<string, string> = {
  F_CASE_HARDENING: "case hardening",
  F_GLITTER: "purpurina",
  F_IRIDESCENCE: "iridescência",
  F_OVERLAY_TEXTURE: "camada sobreposta",
  F_PATINA_AGE: "idade da pátina",
  F_SPRAYPAINT_HALFTONE: "spray em meio-tom"
};

export function missingFeatures(recipe: Recipe): string[] {
  const { color, material, metalness } = recipe;
  const isOn = (name: string) =>
    [color, metalness, material].some((params) => Number(params[name] ?? 0));
  const missing = Object.keys(MISSING)
    .filter(isOn)
    .map((name) => MISSING[name]);
  if (Number(material.g_flPearlescentScale ?? 0) !== 0) {
    missing.push("brilho perolado");
  }
  return missing;
}
