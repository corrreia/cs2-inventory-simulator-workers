/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Where the 3D viewer's files are served from; the rest is the object's key. */
export const MODELS_PREFIX = "/models/";

// The names carry a hash of their content, so a file never changes.
const CACHE_CONTROL = "public, max-age=31536000, immutable";
// Only these folders and kinds of file, whatever else the bucket may hold.
const KEY =
  /^(?:animations|images|materials|models|shaders|textures)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.(?:exr|glb|json|png|webp)$/;

function empty(status: number, headers?: HeadersInit) {
  return new Response(null, {
    headers: { "cache-control": "no-store", ...headers },
    status
  });
}

/** Weak comparison: Cloudflare weakens the ETag of what it compresses. */
function matchesEtag(header: string | null, etag: string) {
  return (
    header !== null &&
    header
      .split(",")
      .map((value) => value.trim().replace(/^W\//, ""))
      .some((value) => value === "*" || value === etag)
  );
}

function getHeaders(object: R2Object) {
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/octet-stream");
  }
  headers.set("cache-control", CACHE_CONTROL);
  headers.set("content-length", String(object.size));
  headers.set("cross-origin-resource-policy", "same-origin");
  headers.set("etag", object.httpEtag);
  headers.set("x-content-type-options", "nosniff");
  return headers;
}

// The DOM's types, loaded too, know nothing of Cloudflare's own cache.
const getCache = () => (caches as unknown as { default: Cache }).default;

/** Serves one file of the private bucket; it never lists or writes. */
export async function serveModel(
  request: Request,
  { MODELS }: Pick<Env, "MODELS">,
  ctx: Pick<ExecutionContext, "waitUntil">
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return empty(405, { allow: "GET, HEAD" });
  }
  const { origin, pathname } = new URL(request.url);
  const key = pathname.slice(MODELS_PREFIX.length);
  if (!KEY.test(key)) {
    return empty(404);
  }
  // Without the query, which would let anyone skip the cache.
  const cacheKey = new Request(`${origin}${pathname}`);
  const etags = request.headers.get("if-none-match");
  const answer = (headers: Headers, body: BodyInit | null) => {
    const etag = headers.get("etag");
    if (etag !== null && matchesEtag(etags, etag.replace(/^W\//, ""))) {
      headers.delete("content-length");
      return new Response(null, { headers, status: 304 });
    }
    return new Response(request.method === "HEAD" ? null : body, { headers });
  };

  const cached = await getCache().match(cacheKey);
  if (cached !== undefined) {
    return answer(new Headers(cached.headers), cached.body);
  }
  if (request.method === "HEAD") {
    const object = await MODELS.head(key);
    return object === null ? empty(404) : answer(getHeaders(object), null);
  }
  const object = await MODELS.get(key, {
    onlyIf: etags === null ? undefined : new Headers({ "if-none-match": etags })
  });
  if (object === null) {
    return empty(404);
  }
  const headers = getHeaders(object);
  if (!("body" in object)) {
    headers.delete("content-length");
    return new Response(null, { headers, status: 304 });
  }
  const response = new Response(object.body, { headers });
  ctx.waitUntil(getCache().put(cacheKey, response.clone()));
  return response;
}
