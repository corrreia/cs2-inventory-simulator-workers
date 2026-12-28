// The label of a sticker slab, which the game prints over the case's texture.
// The texts and their places come from the game's own layout for it.
import * as THREE from "three";

const SIDE = 1024;
/** The page's font is wider than the game's. */
const NARROW = 0.82;

export function printLabel(
  base: THREE.Texture,
  { id, name }: { id: number; name: string }
): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const context = canvas.getContext("2d");
  if (!context) {
    return base;
  }
  context.drawImage(base.image as CanvasImageSource, 0, 0, SIDE, SIDE);
  context.globalAlpha = 0.85;
  context.textBaseline = "middle";
  const line = (
    text: string,
    size: number,
    color: string,
    y: number,
    align: "left" | "right"
  ) => {
    context.save();
    context.font = `600 ${size}px "Noto Sans Variable", sans-serif`;
    context.fillStyle = color;
    context.textAlign = align;
    context.translate(align === "left" ? 25 : 490, y);
    const width = context.measureText(text).width * NARROW;
    context.scale(NARROW * Math.min(1, 465 / Math.max(1, width)), 1);
    context.fillText(text, 0, 0);
    context.restore();
  };
  line("COUNTER-STRIKE 2", 20, "#575757", 35, "left");
  line("MINT GRADED STICKER", 20, "#575757", 35, "right");
  line(name, 30, "#000000", 66, "left");
  line(String(id), 20, "#999999", 98, "right");
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = base.flipY;
  texture.colorSpace = base.colorSpace;
  texture.wrapS = base.wrapS;
  texture.wrapT = base.wrapT;
  texture.anisotropy = base.anisotropy;
  return texture;
}
