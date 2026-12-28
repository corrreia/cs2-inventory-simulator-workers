/** Where the engine reads its files from; a page may point it elsewhere. */
export const files = {
  /** Models, textures, materials and animations, by their path. */
  game: "/models",
  /** The game's painting shaders and the StatTrak counter. */
  shaders: "/models/shaders/v1"
};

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
