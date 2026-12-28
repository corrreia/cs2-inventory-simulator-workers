// The soft dark patch under an item: its height seen from below, blurred.
import * as THREE from "three";

const SIZE = 512;

const BLUR = (axis: string) => `uniform sampler2D source;
varying vec2 vUv;
void main() {
  float sum = 0.0, weights = 0.0;
  for (int i = -8; i <= 8; i++) {
    float w = exp(-float(i * i) / 24.0);
    sum += w * texture2D(source, vUv + vec2(${axis}) * float(i) * 0.0045).a;
    weights += w;
  }
  gl_FragColor = vec4(0.0, 0.0, 0.0, sum / weights);
}`;

const blurMaterial = (axis: string) =>
  new THREE.ShaderMaterial({
    blending: THREE.NoBlending,
    depthTest: false,
    fragmentShader: BLUR(axis),
    uniforms: { source: { value: null } },
    vertexShader: `varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`
  });

export class ContactShadow {
  readonly plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly camera = new THREE.OrthographicCamera();
  private readonly targets = [0, 1].map(
    () => new THREE.WebGLRenderTarget(SIZE, SIZE)
  );
  private readonly depth = new THREE.MeshDepthMaterial({
    side: THREE.DoubleSide
  });
  private readonly blurs = [blurMaterial("1.0, 0.0"), blurMaterial("0.0, 1.0")];
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));

  constructor() {
    const [{ texture }] = this.targets;
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x = -1;
    // Darker the closer the surface is to the floor.
    this.depth.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );",
        "gl_FragColor = vec4(vec3(0.0), pow(1.0 - fragCoordZ, 1.6));"
      );
    };
    this.plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        depthWrite: false,
        map: texture,
        toneMapped: false,
        transparent: true
      })
    );
    this.plane.rotation.x = -Math.PI / 2;
    this.plane.renderOrder = -1;
    this.quad.frustumCulled = false;
  }

  set opacity(value: number) {
    this.plane.material.opacity = value;
  }

  place(center: THREE.Vector3, floor: number, reach: number, height: number) {
    const side = reach * 1.7;
    this.plane.position.set(center.x, floor, center.z);
    this.plane.scale.set(side, side, 1);
    const { camera } = this;
    camera.left = camera.bottom = -side / 2;
    camera.right = camera.top = side / 2;
    camera.near = 0;
    camera.far = Math.max(height * 0.9, reach * 0.25);
    camera.position.set(center.x, floor, center.z);
    // Looking up; its image is mirrored in X against the plane's own UVs.
    camera.up.set(0, 0, -1);
    camera.lookAt(center.x, floor + 1, center.z);
    camera.updateProjectionMatrix();
  }

  dispose() {
    this.targets.forEach((target) => target.dispose());
    this.blurs.forEach((material) => material.dispose());
    this.depth.dispose();
    this.quad.geometry.dispose();
    this.plane.geometry.dispose();
    this.plane.material.dispose();
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const { environment, overrideMaterial } = scene;
    const target = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    const { needsUpdate } = renderer.shadowMap;
    renderer.shadowMap.needsUpdate = false;
    this.plane.visible = false;
    scene.overrideMaterial = this.depth;
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(this.targets[0]);
    renderer.clear();
    renderer.render(scene, this.camera);
    scene.overrideMaterial = overrideMaterial;
    scene.environment = environment;
    for (let pass = 0; pass < 4; pass++) {
      const material = this.blurs[pass % 2];
      material.uniforms.source.value = this.targets[pass % 2].texture;
      this.quad.material = material;
      renderer.setRenderTarget(this.targets[(pass + 1) % 2]);
      renderer.render(this.quad, this.camera);
    }
    renderer.setRenderTarget(target);
    renderer.setClearAlpha(alpha);
    renderer.shadowMap.needsUpdate = needsUpdate;
    this.plane.visible = true;
  }
}
