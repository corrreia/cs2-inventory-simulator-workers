import { createReadStream, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { buildCatalog } from "./catalogo";

// Local-only prototype: the extracted game files are read straight from the
// cs2-lib working copy and never leave this machine.
const LIB = resolve(
  process.env.CS2_LIB_DIR ?? join(homedir(), "Projects/cs2-lib")
);
const ASSETS = join(LIB, "scripts/workdir/output");
// Written by extrair-shaders from the local CS2 installation.
const SHADERS = join(import.meta.dirname, "gerado");
const TYPES: Record<string, string> = {
  ".exr": "application/octet-stream",
  ".glb": "model/gltf-binary",
  ".json": "application/json",
  ".webp": "image/webp"
};

function gameFiles(): Plugin {
  return {
    name: "cs2-game-files",
    configureServer(server) {
      const read = (path: string) =>
        JSON.parse(readFileSync(join(LIB, path), "utf8"));
      const items: {
        id: number;
        parentId?: number;
        modelPath?: string;
        team?: number;
      }[] = read("scripts/data/items.json");
      const byId = new Map(items.map((item) => [item.id, item]));
      const modelMaterials = read("scripts/data/model-materials.json");
      const catalog = JSON.stringify(buildCatalog(LIB));
      server.middlewares.use("/data/catalog", (_request, response) => {
        response.setHeader("content-type", "application/json");
        response.end(catalog);
      });
      server.middlewares.use("/data/item", (request, response) => {
        const id = Number(
          new URL(request.url ?? "", "http://x").searchParams.get("id")
        );
        const item = byId.get(id);
        const modelPath =
          item?.modelPath ?? byId.get(item?.parentId ?? -1)?.modelPath;
        response.statusCode = item && modelPath ? 200 : 404;
        response.setHeader("content-type", "application/json");
        response.end(
          JSON.stringify({
            ...item,
            isTerrorist: item?.team === 0,
            modelPath,
            meshMaterials: modelMaterials[modelPath ?? ""]
          })
        );
      });
      const serve = (route: string, folder: string) =>
        server.middlewares.use(route, (request, response) => {
          const path = decodeURIComponent((request.url ?? "").split("?")[0]);
          const file = resolve(join(folder, path));
          try {
            if (!file.startsWith(folder + sep) || !statSync(file).isFile()) {
              throw new Error("not found");
            }
            response.setHeader(
              "content-type",
              TYPES[extname(file)] ?? "application/octet-stream"
            );
            response.setHeader("content-length", statSync(file).size);
            createReadStream(file).pipe(response);
          } catch {
            response.statusCode = 404;
            response.end();
          }
        });
      serve("/game", ASSETS);
      serve("/shaders", SHADERS);
    }
  };
}

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: join(import.meta.dirname, "../node_modules/.vite-prototipo-3d"),
  plugins: [gameFiles()],
  server: { host: "127.0.0.1", port: 5330, strictPort: true }
});
