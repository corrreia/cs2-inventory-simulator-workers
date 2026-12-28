import * as THREE from "three";

/** Where the engine reads its files from; a page may point it elsewhere. */
export const files = {
  /** Models, textures, materials and animations, by their path. */
  game: "/models",
  /** The game's painting shaders, StatTrak counter, name plate and patches. */
  shaders: "/models/shaders/v1"
};

const extras = new Map<string, Promise<THREE.Texture>>();

/** A texture of our own set; the few there are stay loaded for the page. */
export function fetchTexture(name: string): Promise<THREE.Texture> {
  const known =
    extras.get(name) ??
    new THREE.TextureLoader()
      .loadAsync(`${files.shaders}/${name}`)
      .then((texture) => {
        texture.flipY = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
      })
      .catch((error) => {
        extras.delete(name);
        throw error;
      });
  extras.set(name, known);
  return known;
}

/** A file that didn't arrive, as opposed to one the engine can't draw. */
export class FileError extends Error {
  constructor(
    readonly url: string,
    readonly status: number
  ) {
    super(`${url}: ${status}`);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the game's own files
export async function fetchJson(url: string): Promise<any> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new FileError(url, response.status);
  }
  return response.json();
}
