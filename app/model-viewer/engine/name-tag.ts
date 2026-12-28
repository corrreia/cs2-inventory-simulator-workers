// The plate with a weapon's name, on the spot its model reserves for it.
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { files } from "./files";
import type { Mount } from "./markup";

/** The dark panel's empty part, over a texture this wide. */
const SIDE = 1024;
const PANEL = { height: 100, width: 930, x: 512, y: 76 };
/** Names longer than the panel are squeezed until this, then made smaller. */
const NARROWEST = 0.7;

export class NameTag {
  private readonly canvas = document.createElement("canvas");
  private readonly texture = new THREE.CanvasTexture(this.canvas);

  private constructor(
    private readonly holder: THREE.Object3D,
    private readonly base: CanvasImageSource
  ) {
    this.canvas.width = this.canvas.height = SIDE;
    this.texture.flipY = false;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  static async attach(
    gltf: GLTFLoader,
    root: THREE.Object3D,
    mount: Mount
  ): Promise<NameTag | undefined> {
    const bone = root.getObjectByName(mount.bone);
    if (!bone) {
      return undefined;
    }
    const { scene } = await gltf.loadAsync(
      `${files.shaders}/nametag/nametag_module.glb`
    );
    const holder = new THREE.Group();
    holder.position.fromArray(mount.offset);
    holder.quaternion.fromArray(mount.rotation);
    // As with the StatTrak counter: back to the game's axes and inches.
    scene.quaternion.set(-0.5, -0.5, -0.5, 0.5).invert();
    scene.scale.setScalar(1 / 0.0254);
    holder.add(scene);

    let tag: NameTag | undefined;
    scene.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
        child.frustumCulled = false;
        const material = child.material as THREE.MeshStandardMaterial;
        if (material.map) {
          tag ??= new NameTag(
            holder,
            material.map.image as unknown as CanvasImageSource
          );
          material.map.dispose();
          material.map = tag.texture;
        }
      }
    });
    if (tag) {
      bone.add(holder);
    }
    return tag;
  }

  set(name: string | undefined) {
    this.holder.visible = name !== undefined;
    const context = this.canvas.getContext("2d");
    if (name === undefined || !context) {
      return;
    }
    context.drawImage(this.base, 0, 0, SIDE, SIDE);
    context.fillStyle = "#e8e8e8";
    context.textAlign = "center";
    context.textBaseline = "middle";
    const font = (size: number) =>
      (context.font = `600 ${size}px "Noto Sans Variable", sans-serif`);
    let size = 84;
    font(size);
    const wide = PANEL.width / Math.max(1, context.measureText(name).width);
    if (wide < NARROWEST) {
      size *= wide / NARROWEST;
      font(size);
    }
    context.save();
    context.translate(PANEL.x, PANEL.y);
    context.scale(Math.max(NARROWEST, Math.min(1, wide)), 1);
    context.fillText(name, 0, 0);
    context.restore();
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
  }
}
