// The scene around the item: environments to reflect, key light, floor.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { ContactShadow } from "./contact-shadow";

interface Environment {
  name: string;
  /** Page background, top and bottom. */
  background: [string, string];
  intensity: number;
  key: { color: number; intensity: number; position: [number, number, number] };
  shadow: number;
  build(): THREE.Scene;
  /** How much the reflections are softened. */
  blur: number;
}

const SKY_VERTEX = `varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** A sphere painted by a GLSL expression over the direction `d`. */
function dome(color: string): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.ShaderMaterial({
      fragmentShader: `varying vec3 vDirection;
void main() {
  vec3 d = normalize(vDirection);
  vec3 color;
  ${color}
  gl_FragColor = vec4(color, 1.0);
}`,
      side: THREE.BackSide,
      vertexShader: SKY_VERTEX
    })
  );
}

/** A glowing panel facing the centre. */
function panel(
  color: number,
  strength: number,
  size: [number, number],
  position: [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(...size),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(strength),
      side: THREE.DoubleSide
    })
  );
  mesh.position.set(...position);
  mesh.lookAt(0, 0, 0);
  return mesh;
}

const sceneOf = (...objects: THREE.Object3D[]) =>
  new THREE.Scene().add(...objects);

// All drawn here by code: no photographs, so nothing to license.
export const ENVIRONMENTS: Record<string, Environment> = {
  ceu: {
    background: ["#505050", "#a0a0a0"],
    blur: 0.02,
    build: () =>
      sceneOf(
        dome(`float h = d.y * 0.5 + 0.5;
  color = mix(vec3(0.32, 0.3, 0.27), vec3(0.86, 0.89, 0.93), smoothstep(0.42, 0.62, h));
  color += vec3(1.1, 1.05, 0.95) * smoothstep(0.75, 1.0, h);
  color += vec3(1.6, 1.5, 1.35) * pow(max(dot(d, normalize(vec3(0.5, 0.6, 0.65))), 0.0), 12.0);`)
      ),
    intensity: 1.15,
    key: { color: 0xfff6e8, intensity: 1.3, position: [3, 3, 3] },
    name: "Céu encoberto",
    shadow: 0.55
  },
  estudio: {
    background: ["#17191d", "#3a3e46"],
    blur: 0,
    build: () =>
      sceneOf(
        dome("color = mix(vec3(0.05), vec3(0.16), d.y * 0.5 + 0.5);"),
        panel(0xffffff, 7, [5, 2.2], [0, 6, 0.5]),
        panel(0xfff1dd, 9, [1.4, 5], [5, 1.5, 4]),
        panel(0xdfeaff, 6, [1.4, 5], [5, 1.5, -4]),
        panel(0xffffff, 4, [6, 0.5], [6.5, 3.2, 0]),
        panel(0xdfeaff, 5, [2, 4], [-6, 1, 1]),
        panel(0xffffff, 1.2, [8, 1.2], [3, -4, 0])
      ),
    intensity: 1.05,
    key: { color: 0xffffff, intensity: 1.6, position: [3, 4, 2] },
    name: "Estúdio",
    shadow: 0.8
  },
  poente: {
    background: ["#3c3550", "#d08a5c"],
    blur: 0,
    build: () =>
      sceneOf(
        dome(`float h = d.y;
  color = mix(vec3(1.5, 0.62, 0.25), vec3(0.16, 0.2, 0.42), smoothstep(-0.02, 0.55, h));
  color = mix(vec3(0.12, 0.09, 0.09), color, smoothstep(-0.06, 0.02, h));
  float sun = max(dot(d, normalize(vec3(0.8, 0.16, 0.5))), 0.0);
  color += vec3(2.2, 1.0, 0.4) * pow(sun, 10.0) + vec3(30.0, 17.0, 8.0) * smoothstep(0.994, 0.998, sun);`)
      ),
    intensity: 1.1,
    key: { color: 0xffb27a, intensity: 2.6, position: [4, 1.4, 2.5] },
    name: "Pôr do sol",
    shadow: 0.6
  }
};

export type EnvironmentName = keyof typeof ENVIRONMENTS;

export class Stage {
  readonly renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true
  });
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(25, 1, 0.01, 500);
  readonly controls: OrbitControls;
  /** The key light as the camera sees it, for the iridescence. */
  readonly lightDirection = new THREE.Vector3();
  private readonly key = new THREE.DirectionalLight();
  private readonly contact: ContactShadow;
  private readonly mirror: Reflector;
  private readonly maps = new Map<string, THREE.Texture>();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly bounds = new THREE.Box3();
  private subject: THREE.Object3D | undefined;
  /** Set while the item moves, so its shadows follow. */
  animated = false;
  private stale = true;
  private readonly frames: number[] = [];

  constructor(private readonly host: HTMLElement) {
    const { renderer, scene, key } = this;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    host.append(renderer.domElement);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 3;
    scene.add(key, key.target);
    this.contact = new ContactShadow();
    this.mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
      multisample: 4,
      shader: {
        fragmentShader: `uniform sampler2D tDiffuse;
varying vec4 vUv;
varying vec2 vPlace;
void main() {
  vec2 uv = vUv.xy / vUv.w;
  // A brushed floor: a few taps, wider away from the item.
  vec4 sum = vec4(0.0);
  for (int i = -2; i <= 2; i++) {
    sum += texture2D(tDiffuse, uv + vec2(0.0, float(i) * 0.0016));
  }
  float fade = 1.0 - smoothstep(0.25, 0.5, length(vPlace - 0.5));
  gl_FragColor = vec4(sum.rgb / max(sum.a, 0.001), sum.a / 5.0 * 0.32 * fade);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
        name: "FloorMirror",
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null }
        },
        vertexShader: `uniform mat4 textureMatrix;
varying vec4 vUv;
varying vec2 vPlace;
void main() {
  vPlace = uv;
  vUv = textureMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
      },
      textureHeight: 1024,
      textureWidth: 1024
    });
    (this.mirror.material as THREE.Material).transparent = true;
    (this.mirror.material as THREE.Material).depthWrite = false;
    this.mirror.rotation.x = -Math.PI / 2;
    this.mirror.renderOrder = -2;
    scene.add(this.mirror, this.contact.plane);
    this.setEnvironment("ceu");
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  get anisotropy() {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  /** Frames per second over the last two seconds. */
  get fps() {
    const { frames } = this;
    const span = (frames.at(-1) ?? 0) - frames[0];
    return frames.length > 1 ? ((frames.length - 1) * 1000) / span : 0;
  }

  setEnvironment(name: string) {
    const environment = ENVIRONMENTS[name] ?? ENVIRONMENTS.ceu;
    const map =
      this.maps.get(name) ??
      this.pmrem.fromScene(environment.build(), environment.blur, 0.1, 50, {
        size: 512
      }).texture;
    this.maps.set(name, map);
    this.scene.environment = map;
    this.scene.environmentIntensity = environment.intensity;
    this.key.color.set(environment.key.color);
    this.key.intensity = environment.key.intensity;
    this.key.position.set(...environment.key.position).normalize();
    this.contact.opacity = environment.shadow;
    const [top, bottom] = environment.background;
    this.host.style.background = `linear-gradient(${top}, ${bottom})`;
    this.placeLight();
  }

  setFloor(shadows: boolean, mirror: boolean) {
    this.contact.plane.visible = shadows;
    this.key.castShadow = shadows;
    this.mirror.visible = mirror;
    this.stale = true;
  }

  /** Shows an object and frames it; `side` items lie along Z. */
  show(
    object: THREE.Object3D,
    view: { side: boolean; yaw: number; pitch?: number }
  ) {
    this.clear();
    this.subject = object;
    this.scene.add(object);
    object.updateMatrixWorld(true);
    const box = this.bounds.makeEmpty();
    const point = new THREE.Vector3();
    // Skinned vertices, so the box follows the pose.
    object.traverseVisible((child) => {
      if (!(child instanceof THREE.Mesh)) {
        return;
      }
      child.castShadow = child.receiveShadow = true;
      const index = child.geometry.index;
      const count =
        index?.count ?? child.geometry.getAttribute("position").count;
      const step = Math.max(1, Math.floor(count / 20000));
      for (let i = 0; i < count; i += step) {
        child.getVertexPosition(index ? index.getX(i) : i, point);
        box.expandByPoint(point.applyMatrix4(child.matrixWorld));
      }
    });
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const [width, depth] = view.side ? [size.z, size.x] : [size.x, size.z];
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const distance =
      Math.max(size.y / 2 / tan, width / 2 / tan / this.camera.aspect) * 1.2 +
      depth / 2;
    const pitch = THREE.MathUtils.degToRad(view.pitch ?? 0);
    const angle =
      THREE.MathUtils.degToRad(view.yaw) + (view.side ? Math.PI / 2 : 0);
    this.camera.position
      .copy(center)
      .add(
        new THREE.Vector3(
          Math.sin(angle) * Math.cos(pitch),
          Math.sin(pitch),
          Math.cos(angle) * Math.cos(pitch)
        ).multiplyScalar(distance)
      );
    this.camera.near = distance / 100;
    this.camera.far = distance * 10;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.minDistance = distance * 0.15;
    this.controls.maxDistance = distance * 3;
    this.controls.update();
    // Things that stand touch the floor; weapons and gloves float above it.
    const gap = view.side || size.y < 0.6 * width ? size.y * 0.18 : 0;
    const floor = box.min.y - gap;
    const reach = Math.max(size.x, size.z, size.y * 0.6);
    this.contact.place(center, floor, reach, size.y);
    this.mirror.position.set(center.x, floor - reach * 0.001, center.z);
    this.mirror.scale.setScalar(reach * 3);
    this.placeLight();
    return size;
  }

  clear() {
    if (this.subject) {
      this.scene.remove(this.subject);
      this.subject = undefined;
    }
  }

  /** Call when the item changed shape or moved. */
  refresh() {
    this.stale = true;
  }

  /** The shadow map covers just the item, so its texels stay small. */
  private placeLight() {
    this.stale = true;
    if (this.bounds.isEmpty()) {
      return;
    }
    const { key, bounds } = this;
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const direction = key.position.clone().sub(key.target.position).normalize();
    key.target.position.copy(sphere.center);
    key.position
      .copy(sphere.center)
      .addScaledVector(direction, sphere.radius * 3);
    const { camera } = key.shadow;
    camera.left = camera.bottom = -sphere.radius;
    camera.right = camera.top = sphere.radius;
    camera.near = sphere.radius;
    camera.far = sphere.radius * 5;
    camera.updateProjectionMatrix();
    key.shadow.normalBias = sphere.radius * 0.0025;
    key.shadow.bias = -0.0006;
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (width === 0 || height === 0) {
      return;
    }
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  render(time: number) {
    this.frames.push(time);
    while (time - this.frames[0] > 2000) {
      this.frames.shift();
    }
    this.controls.update();
    this.lightDirection
      .copy(this.key.position)
      .sub(this.key.target.position)
      .normalize()
      .transformDirection(this.camera.matrixWorldInverse);
    if (this.stale || this.animated) {
      this.stale = false;
      this.renderer.shadowMap.needsUpdate = true;
      if (this.contact.plane.visible) {
        const { visible } = this.mirror;
        this.mirror.visible = false;
        this.contact.render(this.renderer, this.scene);
        this.mirror.visible = visible;
      }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
