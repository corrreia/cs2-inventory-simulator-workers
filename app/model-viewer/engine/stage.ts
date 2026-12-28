// The scene around the item: environments to reflect, key light, floor.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { releaseShared } from "./composite";
import { ContactShadow } from "./contact-shadow";

interface Environment {
  /** Page background, top and bottom. */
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
export const ENVIRONMENTS = {
  sky: {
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
    shadow: 0.55
  },
  studio: {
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
    shadow: 0.8
  },
  sunset: {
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
    shadow: 0.6
  }
} satisfies Record<string, Environment>;

export type EnvironmentName = keyof typeof ENVIRONMENTS;

export interface StageOptions {
  environment?: EnvironmentName;
  /** Turn and zoom with the pointer. */
  interactive?: boolean;
  /** Room around the item: 1 touches the edges. Tall items can have more. */
  margin?: number;
  tallMargin?: number;
  /** A floor that reflects the item. */
  mirror?: boolean;
  /** The screen's own by default. */
  pixelRatio?: number;
  shadows?: boolean;
}

export interface View {
  /** Items that lie along Z are seen from the side. */
  side: boolean;
  yaw: number;
  pitch?: number;
}

/**
 * How long to keep drawing after a change, in milliseconds. Some graphics
 * drivers leave the item out until they finish with its new materials, and
 * nothing tells when that is.
 */
const SETTLING_TIME = 2000;

export class Stage {
  readonly renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    powerPreference: "high-performance"
  });
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(25, 1, 0.01, 500);
  readonly controls: OrbitControls;
  /** The key light as the camera sees it, for the iridescence. */
  readonly lightDirection = new THREE.Vector3();
  private readonly key = new THREE.DirectionalLight();
  private readonly contact: ContactShadow;
  private mirror: Reflector | undefined;
  private readonly maps = new Map<string, THREE.Texture>();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly bounds = new THREE.Box3();
  private subject: THREE.Object3D | undefined;
  /** Set while the item moves, so its shadows follow. */
  animated = false;
  /** The item, or only the view, changed since the last frame. */
  private stale = true;
  private dirty = true;
  /** Draw until then as well. */
  private staleUntil = 0;
  private dirtyUntil = 0;
  private isCompiling = false;
  private moved = false;
  private view: View | undefined;
  private readonly frames: number[] = [];
  private readonly observer = new ResizeObserver(() => this.resize());

  constructor(
    private readonly host: HTMLElement,
    private readonly options: StageOptions = {}
  ) {
    const { renderer, scene, key } = this;
    renderer.setPixelRatio(options.pixelRatio ?? Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    host.appendChild(renderer.domElement);
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enabled = options.interactive ?? true;
    this.controls.addEventListener("start", () => (this.moved = true));
    this.pmrem = new THREE.PMREMGenerator(renderer);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.radius = 3;
    scene.add(key, key.target);
    this.contact = new ContactShadow();
    scene.add(this.contact.plane);
    this.setEnvironment(options.environment ?? "sky");
    this.setFloor(options.shadows ?? true, options.mirror ?? false);
    this.observer.observe(host);
    this.resize();
  }

  /** Made when first asked for: it draws the whole scene once more. */
  private createMirror() {
    const mirror = new Reflector(new THREE.PlaneGeometry(1, 1), {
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
    (mirror.material as THREE.Material).transparent = true;
    (mirror.material as THREE.Material).depthWrite = false;
    mirror.rotation.x = -Math.PI / 2;
    mirror.renderOrder = -2;
    this.scene.add(mirror);
    return mirror;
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

  setEnvironment(name: EnvironmentName) {
    const environment: Environment = ENVIRONMENTS[name];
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
    this.key.position
      .set(...environment.key.position)
      .normalize()
      .add(this.key.target.position);
    this.contact.opacity = environment.shadow;
    this.placeLight();
  }

  setFloor(shadows: boolean, mirror: boolean) {
    this.contact.plane.visible = shadows;
    this.key.castShadow = shadows;
    if (mirror && this.mirror === undefined) {
      this.mirror = this.createMirror();
      this.placeFloor();
    }
    if (this.mirror !== undefined) {
      this.mirror.visible = mirror;
    }
    this.refresh();
  }

  /** Shows an object and frames it. */
  show(object: THREE.Object3D, view: View) {
    this.clear();
    this.subject = object;
    this.view = view;
    this.moved = false;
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
    this.frame();
    this.placeFloor();
    this.placeLight();
  }

  private frame() {
    const { bounds, options, view } = this;
    if (view === undefined || bounds.isEmpty()) {
      return;
    }
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const [width, depth] = view.side ? [size.z, size.x] : [size.x, size.z];
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const margin = options.margin ?? 1.2;
    const distance =
      Math.max(
        (size.y / 2 / tan) * (options.tallMargin ?? margin),
        (width / 2 / tan / this.camera.aspect) * margin
      ) +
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
  }

  /** Turns to a point, from the way it faces; without one, to the whole item. */
  focus(target?: { normal: THREE.Vector3; point: THREE.Vector3 }) {
    if (target === undefined) {
      this.moved = false;
      this.frame();
    } else {
      this.moved = true;
      const reach = this.bounds.getSize(new THREE.Vector3()).length() * 0.75;
      this.controls.target.copy(target.point);
      this.camera.position
        .copy(target.normal)
        .setY(target.normal.y * 0.4)
        .normalize()
        .multiplyScalar(reach)
        .add(target.point);
    }
    this.controls.update();
    this.refresh();
  }

  /** What it draws now, as an image. */
  async capture(type: string, quality: number): Promise<Blob> {
    // The drawing is only there until the browser shows it.
    this.stale = true;
    this.render(performance.now());
    return new Promise((resolve, reject) =>
      this.renderer.domElement.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Empty canvas."))),
        type,
        quality
      )
    );
  }

  private placeFloor() {
    const { bounds, view } = this;
    if (view === undefined || bounds.isEmpty()) {
      return;
    }
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const width = view.side ? size.z : size.x;
    // Things that stand touch the floor; weapons and gloves float above it.
    const gap = view.side || size.y < 0.6 * width ? size.y * 0.18 : 0;
    const floor = bounds.min.y - gap;
    const reach = Math.max(size.x, size.z, size.y * 0.6);
    this.contact.place(center, floor, reach, size.y);
    this.mirror?.position.set(center.x, floor - reach * 0.001, center.z);
    this.mirror?.scale.setScalar(reach * 3);
  }

  clear() {
    if (this.subject) {
      this.scene.remove(this.subject);
      this.subject = undefined;
    }
  }

  /** Call when the item changed shape or moved. */
  refresh() {
    this.stale = this.dirty = true;
    this.staleUntil = this.dirtyUntil = performance.now() + SETTLING_TIME;
  }

  dispose() {
    this.clear();
    this.observer.disconnect();
    this.controls.dispose();
    this.contact.dispose();
    this.mirror?.geometry.dispose();
    this.mirror?.dispose();
    this.key.dispose();
    this.maps.forEach((map) => map.dispose());
    this.pmrem.dispose();
    releaseShared();
    this.renderer.dispose();
    // Browsers only allow a few contexts, and free them when they please.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** The shadow map covers just the item, so its texels stay small. */
  private placeLight() {
    this.refresh();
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
    // Keep the item framed until the visitor chooses their own view.
    if (!this.moved) {
      this.frame();
    }
    this.dirtyUntil = performance.now() + SETTLING_TIME;
    this.render(performance.now());
  }

  /** Draws only when something moved or changed. */
  tick(time: number) {
    if (this.isCompiling) {
      return;
    }
    if (
      this.controls.update() ||
      this.dirty ||
      time < this.dirtyUntil ||
      this.animated
    ) {
      this.render(time);
    }
  }

  render(time: number) {
    this.dirty = false;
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
    if (this.stale || time < this.staleUntil || this.animated) {
      this.stale = false;
      this.renderer.shadowMap.needsUpdate = true;
      if (this.contact.plane.visible) {
        const { mirror } = this;
        const visible = mirror?.visible ?? false;
        if (mirror) {
          mirror.visible = false;
        }
        this.contact.render(this.renderer, this.scene);
        if (mirror) {
          mirror.visible = visible;
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
    // Without it, NVIDIA's OpenGL driver may show a frame before it is complete.
    this.renderer.getContext().flush();
    // What waits for its shader was left out.
    if (!this.renderer.info.programs?.every((program) => isReady(program))) {
      this.refresh();
    }
  }

  /** Keeps the last frame up until the shaders something needs are ready. */
  async compile(root: THREE.Object3D) {
    this.isCompiling = true;
    try {
      await this.renderer.compileAsync(root, this.camera, this.scene);
    } finally {
      this.isCompiling = false;
      this.refresh();
    }
  }
}

/** Its types leave this out. */
function isReady(program: THREE.WebGLProgram) {
  return (program as unknown as { isReady(): boolean }).isReady();
}
