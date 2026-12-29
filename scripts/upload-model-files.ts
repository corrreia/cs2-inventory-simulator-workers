/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// Uploads the files scripts/list-model-files.ts lists to the bucket, then
// compares every one with what is there. It only adds: a file already in the
// bucket is left alone, and one that differs stops the upload before it starts.
// Usage: CLOUDFLARE_ACCOUNT_ID=<account> MODELS_BUCKET=<bucket> \
//   npx tsx scripts/upload-model-files.ts files.tsv [--dry-run] [--max-gb=6]
import type { R2Bucket } from "@cloudflare/workers-types";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { getPlatformProxy } from "wrangler";

const CACHE_CONTROL = "public, max-age=31536000, immutable";
const CONCURRENCY = 24;
const TRIES = 5;
const TYPES: Record<string, string> = {
  ".exr": "image/x-exr",
  ".glb": "model/gltf-binary",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp"
};

interface File {
  key: string;
  path: string;
  size: number;
}

const { CLOUDFLARE_ACCOUNT_ID: account, MODELS_BUCKET: bucketName } =
  process.env;
const list = process.argv[2];
if (account === undefined || bucketName === undefined || list === undefined) {
  throw new Error(
    "Set CLOUDFLARE_ACCOUNT_ID and MODELS_BUCKET, and pass the list of files."
  );
}
const isDryRun = process.argv.includes("--dry-run");
const maxGigabytes = Number(
  process.argv.find((value) => value.startsWith("--max-gb="))?.slice(9) ?? 6
);

const md5 = (data: Buffer) => createHash("md5").update(data).digest("hex");

async function forEach<T>(values: T[], run: (value: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < values.length) {
        await run(values[next++]);
      }
    })
  );
}

async function retry<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (attempt === TRIES) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function listBucket(bucket: R2Bucket) {
  const objects = new Map<string, { etag: string; size: number }>();
  let cursor: string | undefined;
  do {
    const page = await retry(() => bucket.list({ cursor }));
    for (const { etag, key, size } of page.objects) {
      objects.set(key, { etag, size });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor !== undefined);
  return objects;
}

/** The files whose object is absent, and those whose object isn't the same. */
async function compare(bucket: R2Bucket, files: File[]) {
  const objects = await listBucket(bucket);
  const absent: File[] = [];
  const different: File[] = [];
  await forEach(files, async (file) => {
    const object = objects.get(file.key);
    if (object === undefined) {
      absent.push(file);
    } else if (
      object.size !== file.size ||
      // An object sent in several parts has no plain MD5 to compare.
      (/^[0-9a-f]{32}$/.test(object.etag) &&
        object.etag !== md5(await readFile(file.path)))
    ) {
      different.push(file);
    }
  });
  return { absent, different, total: objects.size };
}

const files: File[] = [];
for (const line of readFileSync(list, "utf8").trim().split("\n")) {
  const [key, path] = line.split("\t");
  if (TYPES[extname(key)] === undefined) {
    throw new Error(`Unknown kind of file: ${key}`);
  }
  files.push({ key, path, size: (await stat(path)).size });
}
const getGigabytes = (some: File[]) =>
  some.reduce((sum, { size }) => sum + size, 0) / 1e9;

// Reaches the bucket through a binding, which has no limit of requests.
const directory = mkdtempSync(join(tmpdir(), "upload-model-files-"));
const configPath = join(directory, "wrangler.json");
writeFileSync(
  configPath,
  JSON.stringify({
    account_id: account,
    compatibility_date: "2026-01-01",
    name: "upload-model-files",
    r2_buckets: [{ binding: "MODELS", bucket_name: bucketName, remote: true }]
  })
);
const { dispose, env } = await getPlatformProxy<{ MODELS: R2Bucket }>({
  configPath,
  persist: false,
  remoteBindings: true
});
try {
  const before = await compare(env.MODELS, files);
  console.log(
    `${files.length} files listed, ${before.total} objects in the bucket, ` +
      `${before.absent.length} to upload (${getGigabytes(before.absent).toFixed(3)} GB).`
  );
  if (before.different.length > 0) {
    throw new Error(
      `Already there with other content, so nothing was sent:\n${before.different
        .slice(0, 20)
        .map(({ key }) => key)
        .join("\n")}`
    );
  }
  if (getGigabytes(before.absent) > maxGigabytes) {
    throw new Error(`More than ${maxGigabytes} GB, so nothing was sent.`);
  }
  if (!isDryRun) {
    let sent = 0;
    await forEach(before.absent, async ({ key, path }) => {
      const data = await readFile(path);
      await retry(() =>
        env.MODELS.put(key, new Uint8Array(data), {
          httpMetadata: {
            cacheControl: CACHE_CONTROL,
            contentType: TYPES[extname(key)]
          },
          md5: md5(data),
          onlyIf: new Headers({ "if-none-match": "*" }) as never
        })
      );
      if (++sent % 1000 === 0) {
        console.log(
          `${new Date().toISOString()} ${sent}/${before.absent.length}`
        );
      }
    });
    const after = await compare(env.MODELS, files);
    console.log(
      `${after.total} objects in the bucket; ${after.absent.length} absent, ` +
        `${after.different.length} different.`
    );
    if (after.absent.length + after.different.length > 0) {
      process.exitCode = 1;
    }
  }
} finally {
  await dispose();
  rmSync(directory, { recursive: true });
}
