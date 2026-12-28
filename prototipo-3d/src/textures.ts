import * as THREE from "three";
import { EXRLoader } from "three/addons/loaders/EXRLoader.js";

export class Textures {
  private readonly cache = new Map<string, Promise<THREE.Texture>>();
  /** Layers packed into arrays by the compositor, freed with the rest. */
  readonly arrays = new Map<string, THREE.WebGLArrayRenderTarget>();
  private readonly loader = new THREE.TextureLoader();

  constructor(
    private readonly small: boolean,
    private readonly anisotropy: number
  ) {}

  url(path: string): string {
    return `/game${this.small ? path.replace("/textures/", "/textures/512/") : path}`;
  }

  load(path: string, srgb: boolean): Promise<THREE.Texture> {
    const key = `${path}|${srgb}`;
    const cached =
      this.cache.get(key) ??
      (path.endsWith(".exr") ? this.exr(path) : this.image(path, srgb));
    this.cache.set(key, cached);
    return cached;
  }

  private async image(path: string, srgb: boolean) {
    const texture = await this.loader.loadAsync(this.url(path));
    texture.flipY = false;
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = this.anisotropy;
    return texture;
  }

  /** EXRLoader stores rows bottom-up; the glTF UVs count from the top. */
  private async exr(path: string) {
    const texture = await new EXRLoader()
      .setDataType(THREE.FloatType)
      .loadAsync(this.url(path));
    const { data, height } = texture.image as unknown as {
      data: Float32Array;
      height: number;
    };
    const row = data.length / height;
    const flipped = new Float32Array(data.length);
    for (let y = 0; y < height; y++) {
      flipped.set(
        data.subarray(y * row, (y + 1) * row),
        (height - 1 - y) * row
      );
    }
    data.set(flipped);
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  }

  async dispose() {
    this.arrays.forEach((array) => array.dispose());
    for (const texture of this.cache.values()) {
      (await texture.catch(() => undefined))?.dispose();
    }
  }
}
