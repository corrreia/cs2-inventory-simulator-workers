// The StatTrak counter, on the spot each weapon's model reserves for it.
import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { fetchJson, files } from "./files";

export const MAX_COUNT = 999999;
const DIGITS = 6;
/** The atlas has 16 cells a row: an unlit zero, then 0 to 9. */
const CELL = 1 / 16;

interface Mount {
  bone: string;
  offset: number[];
  rotation: number[];
}
type Mounts = Record<string, { legacy?: Mount; stattrak?: Mount }>;

let mounts: Promise<Mounts> | undefined;

function loadMounts() {
  mounts ??= fetchJson(`${files.shaders}/stattrak/mounts.json`).catch(
    (error) => {
      mounts = undefined;
      throw error;
    }
  );
  return mounts;
}

export class Counter {
  private constructor(
    private readonly holder: THREE.Object3D,
    private readonly screen: THREE.BufferAttribute,
    /** Each corner's digit, and its place inside that digit's cell. */
    private readonly corners: { digit: number; x: number }[]
  ) {}

  /** Undefined when the weapon has nowhere to put one. */
  static async attach(
    gltf: GLTFLoader,
    root: THREE.Object3D,
    modelPath: string,
    isKnife: boolean,
    isLegacy: boolean
  ): Promise<Counter | undefined> {
    const name = modelPath.replace(/^.*\/|\.glb$/g, "");
    const mount = (await loadMounts())[name];
    const spot = (isLegacy ? mount?.legacy : undefined) ?? mount?.stattrak;
    const bone = spot && root.getObjectByName(spot.bone);
    if (!bone) {
      return undefined;
    }
    const file = await gltf.loadAsync(
      `${files.shaders}/stattrak/stattrak_module${isKnife ? "_knife" : ""}.glb`
    );
    const holder = new THREE.Group();
    holder.position.fromArray(spot.offset);
    holder.quaternion.fromArray(spot.rotation);
    // The exporter turned the counter upright and into metres; the bones are
    // still in the game's own axes and inches.
    file.scene.quaternion.set(-0.5, -0.5, -0.5, 0.5).invert();
    file.scene.scale.setScalar(1 / 0.0254);
    holder.add(file.scene);
    bone.add(holder);

    let counter: Counter | undefined;
    file.scene.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) {
        return;
      }
      child.castShadow = true;
      const material = child.material as THREE.MeshStandardMaterial;
      if (!/display/.test(material.name)) {
        return;
      }
      if (isKnife) {
        // Knives have the number scratched in: only the scratches show, and
        // the exporter drops the mask that says where they are.
        material.alphaTest = 0;
        material.polygonOffset = true;
        material.polygonOffsetFactor = material.polygonOffsetUnits = -4;
        material.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <alphatest_fragment>",
            "if (length(texture2D(normalMap, vNormalMapUv).xy - 0.5) < 0.12) discard;"
          );
        };
        material.customProgramCacheKey = () => "stattrak-scratches";
        child.castShadow = false;
      } else {
        material.emissiveMap = material.map;
        material.emissive.set(0xffffff);
        material.emissiveIntensity = 1.4;
      }
      const uv = child.geometry.getAttribute("uv") as THREE.BufferAttribute;
      // The whole part of U says which digit a corner belongs to.
      const corners = Array.from({ length: uv.count }, (_, i) => {
        const digit = Math.floor(uv.getX(i) + 1e-4) - 1;
        return { digit, x: uv.getX(i) - digit - 1 - digit * CELL };
      });
      counter = new Counter(holder, uv, corners);
    });
    return counter;
  }

  set visible(visible: boolean) {
    this.holder.visible = visible;
  }

  set(count: number) {
    const text = String(count).padStart(DIGITS);
    this.corners.forEach(({ digit, x }, i) => {
      const cell = text[digit] === " " ? 0 : Number(text[digit]) + 1;
      this.screen.setX(i, x + cell * CELL);
    });
    this.screen.needsUpdate = true;
  }
}
