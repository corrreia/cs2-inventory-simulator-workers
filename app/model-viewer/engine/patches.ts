// Patches sewn on an agent's clothes, where its model says (csgo_character with
// F_PATCHES). Adapted from ChainSkins/cs2-3d-viewer
// (src/lib/viewer/agent-patches.ts), MIT License, Copyright (c) 2026
// ChainSkins. See ORIGEM-DAS-FORMULAS.md and LICENSE-cs2-3d-viewer.txt.
import * as THREE from "three";
import { fetchTexture } from "./files";
import { readMaterial, type LoadJson, type Raw } from "./recipe";
import type { Textures } from "./textures";

interface Slot {
  material: string;
  offset: [number, number];
  scale: number;
  rotation: number;
  squash: number;
  /** How big the cloth behind is; 0 without one. */
  backingScale: number;
  backing?: string;
}

const COUNT = 3;
const indices = Array.from({ length: COUNT }, (_, i) => i);
const base = (path: string) => path.replace(/^.*\/|\.\w+$/g, "");

const GLSL = `
uniform sampler2D ${indices.map((i) => `uPatch${i}, uCloth${i}`).join(", ")};
uniform vec4 uPatchShape[${COUNT}]; // scale, squash, rotation, cloth
uniform vec2 uPatchOffset[${COUNT}];
uniform bool uPatchWorn[${COUNT}];
vec2 onPatch(vec2 p, float scale, vec4 shape) {
  vec2 q = p * scale * vec2(1.0, shape.y);
  float c = cos(shape.z), s = sin(shape.z);
  return vec2(q.x * c - q.y * s, q.x * s + q.y * c) + 0.5;
}
void sew(inout vec3 color, sampler2D patchTexture, sampler2D cloth, vec2 p, vec4 shape) {
  float backing = abs(shape.w);
  vec2 front = onPatch(p, shape.x * max(1.0, backing), shape);
  vec2 back = onPatch(p, backing > 0.0 && backing < 1.0 ? shape.x / backing : shape.x, shape);
  bool inFront = front == clamp(front, 0.0, 1.0), behind = back == clamp(back, 0.0, 1.0);
  vec4 f = texture2D(patchTexture, front) * float(inFront);
  vec4 b = texture2D(cloth, back) * float(behind && backing > 0.0);
  color = mix(mix(color, b.rgb, b.a), f.rgb / max(f.a, 1e-4) * f.a, f.a);
}`;

export class Patches {
  private readonly uniforms: Record<string, THREE.IUniform> = {
    uPatchOffset: { value: indices.map(() => new THREE.Vector2()) },
    uPatchShape: { value: indices.map(() => new THREE.Vector4(1, 1, 0, 0)) },
    uPatchWorn: { value: new Int32Array(COUNT) },
    ...Object.fromEntries(
      indices.flatMap((i) => [
        [`uPatch${i}`, { value: null }],
        [`uCloth${i}`, { value: null }]
      ])
    )
  };

  private constructor(
    private readonly slots: Slot[],
    private readonly meshes: THREE.Mesh[]
  ) {}

  /** Undefined for agents without anywhere to put them. */
  static prepare(meshes: THREE.Mesh[], model: Raw): Patches | undefined {
    const slots: Slot[] = model.patchSlots ?? [];
    const patches = new Patches(slots, meshes);
    const dressed = new Set<THREE.Material>();
    for (const mesh of meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      const mine = slots
        .map((slot, i) => ({ i, slot }))
        .filter(({ slot }) => base(slot.material) === material.name);
      if (mine.length > 0 && material.map && !dressed.has(material)) {
        dressed.add(material);
        patches.dress(
          material,
          mine.map(({ i }) => i)
        );
      }
    }
    return dressed.size > 0 ? patches : undefined;
  }

  /** A patch on its own, over the card the game shows it on. */
  static async card(materialPath: string, textures: Textures, json: LoadJson) {
    const source = readMaterial(await json(materialPath));
    const [map, normalMap] = await Promise.all([
      textures.load(String(source.g_tColor), true),
      textures.load(String(source.g_tNormal), false)
    ]);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      uv.setY(i, 1 - uv.getY(i));
    }
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        alphaTest: 0.5,
        map,
        name: "card",
        normalMap,
        roughness: 0.8,
        side: THREE.DoubleSide
      })
    );
    const [x, y] = [source.g_vPatch0Offset ?? [0, 0]].flat().map(Number);
    const patches = Patches.prepare([mesh], {
      patchSlots: [
        {
          backingScale: 0,
          material: "card",
          offset: [x, y],
          rotation: Number(source.g_flPatch0Rotation ?? 0),
          scale: Number(source.g_flPatch0Scale ?? 1),
          squash: Number(source.g_flPatch0Squash ?? 1)
        }
      ]
    });
    await patches?.set({ 0: materialPath }, textures, json);
    return mesh;
  }

  async set(
    worn: Record<number, string>,
    textures: Textures,
    loadJson: LoadJson
  ) {
    const loaded = await Promise.all(
      this.slots.map(async (slot, i) => {
        if (worn[i] === undefined) {
          return undefined;
        }
        const material = readMaterial(await loadJson(worn[i]));
        const [front, cloth] = await Promise.all([
          textures.load(String(material.g_tPatch0), true),
          slot.backingScale !== 0 && slot.backing
            ? fetchTexture(`patches/${base(slot.backing)}.webp`)
            : null
        ]);
        return { cloth, front };
      })
    );
    this.slots.forEach((slot, i) => {
      const { uniforms } = this;
      const patch = loaded[i];
      uniforms.uPatchWorn.value[i] = Number(patch !== undefined);
      uniforms[`uPatch${i}`].value = patch?.front ?? null;
      uniforms[`uCloth${i}`].value = patch?.cloth ?? null;
      uniforms.uPatchOffset.value[i].fromArray(slot.offset);
      uniforms.uPatchShape.value[i].set(
        slot.scale,
        slot.squash || 1,
        slot.rotation,
        patch?.cloth ? slot.backingScale : 0
      );
    });
  }

  /** A slot's place on the posed agent, and the way it faces. */
  locate(index: number) {
    const slot = this.slots[index];
    if (!slot) {
      return undefined;
    }
    const target = new THREE.Vector2(...slot.offset).addScalar(0.5);
    const triangle = new THREE.Triangle();
    const corners = [0, 1, 2].map(() => new THREE.Vector3());
    const spots = [0, 1, 2].map(() => new THREE.Vector2());
    for (const mesh of this.meshes) {
      if ((mesh.material as THREE.Material).name !== base(slot.material)) {
        continue;
      }
      const uv = mesh.geometry.getAttribute("uv");
      const { index: order } = mesh.geometry;
      const count = order?.count ?? uv.count;
      for (let i = 0; i < count; i += 3) {
        const at = [0, 1, 2].map((k) => order?.getX(i + k) ?? i + k);
        at.forEach((vertex, k) =>
          spots[k].set(uv.getX(vertex), uv.getY(vertex))
        );
        const weights = barycentric(target, spots);
        if (weights === undefined) {
          continue;
        }
        at.forEach((vertex, k) =>
          mesh
            .getVertexPosition(vertex, corners[k])
            .applyMatrix4(mesh.matrixWorld)
        );
        triangle.set(corners[0], corners[1], corners[2]);
        const point = new THREE.Vector3();
        corners.forEach((corner, k) =>
          point.addScaledVector(corner, weights[k])
        );
        return { normal: triangle.getNormal(new THREE.Vector3()), point };
      }
    }
    return undefined;
  }

  private dress(material: THREE.MeshStandardMaterial, slots: number[]) {
    const compile = material.onBeforeCompile.bind(material);
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => `${key}:patches:${slots.join()}`;
    material.onBeforeCompile = (shader, renderer) => {
      compile(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${GLSL}`)
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>\n${slots
            .map(
              (i) =>
                `if (uPatchWorn[${i}]) sew(diffuseColor.rgb, uPatch${i}, uCloth${i}, vMapUv - 0.5 - uPatchOffset[${i}], uPatchShape[${i}]);`
            )
            .join("\n")}`
        );
    };
    material.needsUpdate = true;
  }
}

function barycentric(p: THREE.Vector2, [a, b, c]: THREE.Vector2[]) {
  const area = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
  if (area === 0) {
    return undefined;
  }
  const v = ((p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y)) / area;
  const w = ((b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)) / area;
  return v >= 0 && w >= 0 && v + w <= 1 ? [1 - v - w, v, w] : undefined;
}
