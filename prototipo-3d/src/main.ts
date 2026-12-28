import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { paint, type PaintResult } from "./paint";
import { readMaterial, runRecipe, type LoadJson } from "./recipe";
import { Textures } from "./textures";
import { applyWeaponEffects } from "./weapon-effects";

const SAMPLES: [number, string][] = [
  [222, "AK-47 | Redline (modelo antigo)"],
  [11276, "AK-47 | Inheritance (modelo novo)"],
  [1327, "Karambit | Fade"],
  [28169, "Agente SAS"],
  [28168, "Agente T"],
  [28164, "Galinha Silkie"]
];
// The clips the published site asks its viewer for, plus the pets' idle.
const POSES = {
  agentCt: "/animations/ui_anims.inventory_pose.ct.cu_ct_pose05_e4909fb2.json",
  agentT: "/animations/ui_anims.inventory_pose.t.cu_t_pose04_30039938.json",
  pet: "/animations/chicken.world.chick_idle01_001f31b5.json"
};

interface Item {
  id: number;
  type: string;
  team?: number;
  modelPath: string;
  materialPath?: string;
  isLegacyModel?: boolean;
  meshMaterials?: Record<string, string[]>;
  wearMin?: number;
  wearMax?: number;
}

const query = new URLSearchParams(location.search);
const element = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const itemInput = element<HTMLSelectElement>("item");
const wearInput = element<HTMLInputElement>("wear");
const seedInput = element<HTMLInputElement>("seed");
const resInput = element<HTMLSelectElement>("res");
const info = element("info");

/** An overcast sky: soft light without the bright panels that wash out metal. */
function softSky(): THREE.Scene {
  const sky = new THREE.Scene();
  sky.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(10, 32, 16),
      new THREE.ShaderMaterial({
        fragmentShader: `varying vec3 vDirection;
          void main() {
            vec3 d = normalize(vDirection);
            float up = smoothstep(-0.25, 0.7, d.y);
            float sun = pow(max(dot(d, normalize(vec3(0.5, 0.75, 0.4))), 0.0), 12.0);
            gl_FragColor = vec4(mix(vec3(0.16, 0.15, 0.14), vec3(1.0, 1.03, 1.08), up) + sun * vec3(3.0, 2.8, 2.5), 1.0);
          }`,
        side: THREE.BackSide,
        vertexShader: `varying vec3 vDirection;
          void main() {
            vDirection = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`
      })
    )
  );
  return sky;
}

const renderer = new THREE.WebGLRenderer({
  alpha: true,
  antialias: true,
  preserveDrawingBuffer: true
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(softSky(), 0.02).texture;
scene.environmentIntensity = Number(query.get("env") ?? 1.4);
const key = new THREE.DirectionalLight(
  0xffffff,
  Number(query.get("key") ?? 1.2)
);
key.position.set(2, 3, 4);
scene.add(key);
const camera = new THREE.PerspectiveCamera(25, 1, 0.01, 100);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

const json: LoadJson = async (path) => {
  const response = await fetch(`/game${path}`);
  if (!response.ok) {
    throw new Error(`${path}: ${response.status}`);
  }
  return response.json();
};

/** The key light as the camera sees it, for the iridescence. */
const lightDirection = new THREE.Vector3();
let current: { dispose(): void } | undefined;
let mixer: THREE.AnimationMixer | undefined;
let generation = 0;
const frozenTime = query.has("t") ? Number(query.get("t")) : undefined;

/**
 * The hens' plumage: one quarter of a detail texture multiplied over the base
 * colour, darkened inside the tint mask. The game picks the quarter, hue and contrast per hen from random
 * attributes; like the published site, this uses their middle value (0.5) for
 * the quarter and brightness, and leaves out hue, contrast and iridescence.
 */
async function applyPlumage(meshes: THREE.Mesh[], textures: Textures) {
  for (const mesh of meshes) {
    const material = mesh.material as THREE.MeshStandardMaterial;
    const source = readMaterial(
      await json(`/materials/${material.name}.vmat.json`)
    );
    const {
      g_tAnisoGloss: gloss,
      g_tDetail: detail,
      g_tTintMask: mask
    } = source;
    if (typeof detail !== "string" || typeof mask !== "string") {
      continue;
    }
    const uniforms = {
      uDetail: { value: await textures.load(detail, true) },
      uTintMask: { value: await textures.load(mask, false) }
    };
    // csgo_character keeps the roughness elsewhere (here, the gloss texture).
    material.metalnessMap = material.roughnessMap = null;
    material.metalness = 0;
    material.roughness = 0.7;
    if (typeof gloss === "string") {
      material.roughnessMap = await textures.load(gloss, false);
      material.roughness = 1;
    }
    material.customProgramCacheKey = () => "plumage";
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform sampler2D uDetail, uTintMask;"
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          diffuseColor.rgb *= texture2D(uDetail, vMapUv * 0.5 + vec2(0.0, 0.5)).rgb
            * mix(1.0, 0.8, texture2D(uTintMask, vMapUv).r);`
        );
    };
    material.needsUpdate = true;
  }
}

/**
 * Weapon and pet GLBs only embed 4x4 placeholders: their real textures are the
 * ones their material names. Agents are the exception and embed their own.
 */
async function applyBaseTextures(meshes: THREE.Mesh[], textures: Textures) {
  for (const mesh of meshes) {
    const material = mesh.material as THREE.MeshStandardMaterial;
    const source = readMaterial(
      await json(`/materials/${material.name}.vmat.json`)
    );
    const load = (name: string, srgb: boolean) => {
      const path = source[name];
      return typeof path === "string" ? textures.load(path, srgb) : null;
    };
    const [color, normal, ao, surface] = await Promise.all([
      load("g_tColor", true),
      load("g_tNormal", false),
      load("g_tAmbientOcclusion", false),
      load("g_tMetalness", false)
    ]);
    material.map = color;
    material.normalMap = normal;
    material.aoMap = ao;
    material.roughnessMap = material.metalnessMap = surface;
    if (!surface) {
      material.needsUpdate = true;
      continue;
    }
    // Valve packs R roughness, G metalness; three.js reads G and B.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          "float roughnessFactor = roughness * texture2D(roughnessMap, vRoughnessMapUv).r;"
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "float metalnessFactor = metalness * texture2D(metalnessMap, vMetalnessMapUv).g;"
        );
    };
    material.customProgramCacheKey = () => "valve-surface";
    material.needsUpdate = true;
  }
}

async function applyPaint(
  item: Item,
  meshes: THREE.Mesh[],
  materials: string[],
  textures: Textures,
  size: number
) {
  const results: PaintResult[] = [];
  for (const name of materials) {
    if (/sticker_gaps/.test(name)) {
      continue;
    }
    const target = readMaterial(await json(`/materials/${name}.vmat.json`));
    if (typeof target.composite_inputs !== "string") {
      continue;
    }
    const recipe = await runRecipe(
      item.materialPath ?? "",
      target,
      { seed: Number(seedInput.value), wear: Number(wearInput.value) },
      json
    );
    const result = await paint(renderer, textures, recipe, size);
    results.push(result);
    const normalPath = recipe.material.g_tNormal;
    const aoPath = recipe.material.g_tAmbientOcclusion;
    const ao =
      typeof aoPath === "string"
        ? await textures.load(aoPath, false)
        : undefined;
    const normal =
      typeof normalPath === "string" && normalPath !== target.g_tNormal
        ? await textures.load(normalPath, false)
        : undefined;
    for (const mesh of meshes) {
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (material.name !== name) {
        continue;
      }
      material.map = result.color;
      material.color.set(0xffffff);
      material.roughnessMap = material.metalnessMap = result.surface;
      material.roughness = material.metalness = 1;
      await applyWeaponEffects(
        material,
        recipe.material,
        textures,
        lightDirection
      );
      if (ao) {
        material.aoMap = ao;
      }
      if (normal) {
        material.normalMap = normal;
      }
      material.needsUpdate = true;
    }
  }
  return results;
}

function frame(object: THREE.Object3D, item: Item) {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  // Skinned vertices, so the box follows the pose.
  object.traverseVisible((child) => {
    if (child instanceof THREE.Mesh) {
      const count = child.geometry.getAttribute("position").count;
      for (let i = 0; i < count; i += 3) {
        child.getVertexPosition(i, point);
        box.expandByPoint(point.applyMatrix4(child.matrixWorld));
      }
    }
  });
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const side = ["weapon", "melee"].includes(item.type);
  // Weapons lie along Z; agents and pets look down +Z.
  const [width, depth] = side ? [size.z, size.x] : [size.x, size.z];
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distance =
    Math.max(size.y / 2 / tan, width / 2 / tan / camera.aspect) * 1.12 +
    depth / 2;
  const angle = Number(query.get("yaw") ?? 0) * THREE.MathUtils.DEG2RAD;
  const direction = side
    ? new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
    : new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle));
  camera.position.copy(center).addScaledVector(direction, distance);
  controls.target.copy(center);
  controls.update();
  return size;
}

async function show(resetWear: boolean) {
  const mine = ++generation;
  info.textContent = "A carregar…";
  document.body.dataset.state = "loading";
  performance.clearResourceTimings();
  const response = await fetch(`/data/item?id=${itemInput.value}`);
  if (!response.ok) {
    throw new Error(`Item ${itemInput.value} não existe`);
  }
  const item: Item = await response.json();
  wearInput.min = String(item.wearMin ?? 0);
  wearInput.max = String(item.wearMax ?? 1);
  if (resetWear) {
    wearInput.value = query.get("wear") ?? String(item.wearMin ?? 0);
  }
  element("wearText").textContent = Number(wearInput.value).toFixed(3);

  const small = resInput.value === "512";
  const textures = new Textures(
    small,
    renderer.capabilities.getMaxAnisotropy()
  );
  const isAgent = item.type === "agent";
  const model = await gltf.loadAsync(
    `/game${small && isAgent ? item.modelPath.replace("/models/", "/models/512/") : item.modelPath}`
  );
  const root = model.scene;
  const groups = item.meshMaterials ?? {};
  const body =
    "body_legacy" in groups && (item.isLegacyModel || !("body_hd" in groups))
      ? "body_legacy"
      : "body_hd";
  const meshes: THREE.Mesh[] = [];
  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }
    child.frustumCulled = false;
    const name = `${child.name} ${child.parent?.name}`;
    const hidden = isAgent
      ? /defusekit|firstperson/.test(name)
      : body in groups && !name.includes(body);
    child.visible = !hidden;
    if (!hidden) {
      meshes.push(child);
    }
  });

  if (!isAgent) {
    await applyBaseTextures(meshes, textures);
  }
  const painted = item.materialPath
    ? await applyPaint(
        item,
        meshes,
        groups[body] ?? [],
        textures,
        small ? 1024 : 2048
      )
    : [];
  if (item.type === "pet") {
    await applyPlumage(meshes, textures);
  }
  let clipName = "";
  const pose = isAgent
    ? item.team === 0
      ? POSES.agentT
      : POSES.agentCt
    : item.type === "pet"
      ? POSES.pet
      : undefined;
  let nextMixer: THREE.AnimationMixer | undefined;
  if (pose && query.get("pose") !== "0") {
    const clip = THREE.AnimationClip.parse((await json(pose)) as never);
    clipName = clip.name;
    const before = clip.tracks.length;
    clip.tracks = clip.tracks.filter((track) =>
      root.getObjectByName(track.name.split(".")[0])
    );
    clipName += ` (${clip.tracks.length}/${before} pistas)`;
    nextMixer = new THREE.AnimationMixer(root);
    nextMixer.clipAction(clip).play();
    nextMixer.update(frozenTime ?? 0);
  }
  if (mine !== generation) {
    painted.forEach((result) => result.dispose());
    void textures.dispose();
    return;
  }
  current?.dispose();
  mixer = nextMixer;
  scene.add(root);
  current = {
    dispose() {
      scene.remove(root);
      painted.forEach((result) => result.dispose());
      void textures.dispose();
      root.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
        }
      });
    }
  };
  const size = frame(root, item);
  const files = (
    performance.getEntriesByType("resource") as PerformanceResourceTiming[]
  )
    .filter((entry) => entry.name.includes("/game/"))
    .map((entry) => ({
      bytes: entry.encodedBodySize,
      path: new URL(entry.name).pathname.replace("/game", "")
    }));
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  const report = {
    body: item.materialPath ? body : undefined,
    clip: clipName,
    files,
    size: size.toArray(),
    style: painted.map((result) => result.style).join(", "),
    total
  };
  Object.assign(window, { report });
  info.textContent = [
    report.style && `Pintura: ${report.style}`,
    report.body && `Malha: ${report.body}`,
    clipName && `Animação: ${clipName}`,
    `Descarregado: ${(total / 1e6).toFixed(2)} MB em ${files.length} ficheiros`
  ]
    .filter(Boolean)
    .join("\n");
  document.body.dataset.state = "ready";
}

function start(resetWear: boolean) {
  show(resetWear).catch((error: unknown) => {
    info.textContent = `Erro: ${error instanceof Error ? error.message : error}`;
    document.body.dataset.state = "error";
  });
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}

const requested = query.get("item") ?? String(SAMPLES[0][0]);
if (!SAMPLES.some(([id]) => String(id) === requested)) {
  SAMPLES.push([Number(requested), `Item ${requested}`]);
}
for (const [id, name] of SAMPLES) {
  itemInput.add(new Option(name, String(id), false, String(id) === requested));
}
seedInput.value = query.get("seed") ?? "1";
resInput.value = query.get("res") ?? "full";
document.body.classList.toggle("bare", query.has("bare"));
itemInput.onchange = () => {
  query.delete("wear");
  start(true);
};
wearInput.onchange =
  seedInput.onchange =
  resInput.onchange =
    () => start(false);
addEventListener("resize", resize);
resize();
start(true);
const clock = new THREE.Timer();
renderer.setAnimationLoop(() => {
  clock.update();
  if (frozenTime === undefined) {
    mixer?.update(clock.getDelta());
  }
  controls.update();
  lightDirection
    .copy(key.position)
    .normalize()
    .transformDirection(camera.matrixWorldInverse);
  renderer.render(scene, camera);
});
