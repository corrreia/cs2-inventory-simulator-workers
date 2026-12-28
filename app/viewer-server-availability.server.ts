/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { waitUntil } from "cloudflare:workers";
import { VIEWER_EMBED_URL } from "~/env.server";
import { steamCallbackUrl, viewerKey } from "~/models/rule.server";
import { getErrorMessage } from "~/shared/misc";
import { logError } from "~/shared/monitoring";
import {
  DEFAULT_VIEWER_EMBED_URL,
  ViewerCatalog,
  ViewerServerReason,
  ViewerServerStatus
} from "./viewer";

export const VIEWER_FETCH_TIMEOUT_MS = 5_000;

export const VIEWER_CATALOG_REFRESH_MS = 300_000;

// The rate-limit endpoint throttles its own callers to about one a minute.
export const VIEWER_RATE_LIMIT_REFRESH_MS = 60_000;

export const VIEWER_RETRY_MS = 30_000;

// Floor for waits derived from the viewer's clock (Retry-After, resetAt), so a
// skewed or already-passed deadline can't make every request ask again.
export const VIEWER_RATE_LIMIT_MIN_WAIT_MS = 5_000;

// How long a request waits for the first answers of a new isolate. The page
// isn't revalidated on its own, so answering "pending" right away would leave
// that visitor without 3D.
export const VIEWER_COLD_WAIT_MS = 1_500;

// The share of the public per-origin quota left for the viewer's own traffic;
// below it, the server stops handing out 3D.
export const VIEWER_MIN_REMAINING_RATIO = 0.1;

type CatalogState =
  { status: "ok"; catalog: ViewerCatalog } | { status: "failed" };

type RateLimitState =
  | { status: "ok" }
  | {
      status: Extract<ViewerServerReason, `rate-limit-${string}`>;
      retryAt: number;
    };

interface RateLimitResponse {
  limit: number | null;
  remaining: number | null;
  resetAt: number | null;
}

/**
 * An answer from the viewer, kept for the isolate. An expired one is still
 * used while a new one is fetched after the response, so only the first request
 * waits.
 */
class CachedAnswer<State extends { status: string }> {
  private cached?: { expiresAt: number; state: State };
  private refreshing = false;

  constructor(
    private readonly load: () => Promise<{ state: State; ttl: number }>
  ) {}

  async get() {
    if (this.cached === undefined) {
      // Each request makes its own first call: a Worker can't wait on a fetch
      // that another request started.
      const loading = this.refresh();
      waitUntil(loading);
      await Promise.race([
        loading,
        new Promise((resolve) => setTimeout(resolve, VIEWER_COLD_WAIT_MS))
      ]);
    } else if (this.cached.expiresAt <= Date.now() && !this.refreshing) {
      this.refreshing = true;
      waitUntil(
        this.refresh().finally(() => {
          this.refreshing = false;
        })
      );
    }
    return this.cached?.state;
  }

  private async refresh() {
    const { state, ttl } = await this.load();
    this.cached = { expiresAt: Date.now() + ttl, state };
  }
}

function getViewerOrigin() {
  return new URL(VIEWER_EMBED_URL || DEFAULT_VIEWER_EMBED_URL).origin;
}

function isTrustedHostname(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "cstrike.app" ||
    hostname.endsWith(".cstrike.app")
  );
}

function parseCatalog(data: unknown): ViewerCatalog | undefined {
  const catalog = data as Partial<ViewerCatalog> | null;
  if (
    typeof catalog?.maxId !== "number" ||
    !Number.isFinite(catalog.maxId) ||
    !Array.isArray(catalog.holes)
  ) {
    return undefined;
  }
  const holes = catalog.holes.filter(
    (range): range is [number, number] =>
      Array.isArray(range) &&
      range.length === 2 &&
      typeof range[0] === "number" &&
      typeof range[1] === "number"
  );
  return { maxId: catalog.maxId, holes };
}

async function loadCatalog(): Promise<{ state: CatalogState; ttl: number }> {
  let failure: string;
  try {
    const response = await fetch(`${getViewerOrigin()}/api/catalog`, {
      signal: AbortSignal.timeout(VIEWER_FETCH_TIMEOUT_MS)
    });
    const catalog = response.ok
      ? parseCatalog(await response.json())
      : undefined;
    if (catalog !== undefined) {
      return {
        state: { status: "ok", catalog },
        ttl: VIEWER_CATALOG_REFRESH_MS
      };
    }
    failure = response.ok ? "invalid payload" : `HTTP ${response.status}`;
  } catch (error) {
    failure = getErrorMessage(error);
  }
  logError("3D viewer: catalog fetch failed.", { extra: { failure } });
  return { state: { status: "failed" }, ttl: VIEWER_RETRY_MS };
}

function blockRateLimit(
  status: Extract<RateLimitState, { retryAt: number }>["status"],
  ttl: number,
  detail?: string
): { state: RateLimitState; ttl: number } {
  // `status` is a fixed set, so it can stay in the message.
  logError(`3D viewer: paused (${status}).`, {
    extra: { detail, retryInSeconds: Math.round(ttl / 1000) }
  });
  return { state: { status, retryAt: Date.now() + ttl }, ttl };
}

async function loadRateLimit(): Promise<{
  state: RateLimitState;
  ttl: number;
}> {
  try {
    const [callbackUrl, key] = await Promise.all([
      steamCallbackUrl.get(),
      viewerKey.get()
    ]);
    const { hostname } = new URL(callbackUrl);
    if (key.trim() !== "" || isTrustedHostname(hostname)) {
      return { state: { status: "ok" }, ttl: VIEWER_RATE_LIMIT_REFRESH_MS };
    }
    const response = await fetch(`${getViewerOrigin()}/api/rate-limit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ domain: hostname }),
      signal: AbortSignal.timeout(VIEWER_FETCH_TIMEOUT_MS)
    });
    if (response.status === 429) {
      const retryAfterSeconds = Number(
        response.headers.get("Retry-After") ?? NaN
      );
      return blockRateLimit(
        "rate-limit-check-throttled",
        Math.max(
          Number.isFinite(retryAfterSeconds)
            ? retryAfterSeconds * 1000
            : VIEWER_RETRY_MS,
          VIEWER_RATE_LIMIT_MIN_WAIT_MS
        )
      );
    }
    if (!response.ok) {
      return blockRateLimit(
        "rate-limit-check-failed",
        VIEWER_RETRY_MS,
        `HTTP ${response.status}`
      );
    }
    const { limit, remaining, resetAt } =
      (await response.json()) as RateLimitResponse;
    if (
      limit !== null &&
      remaining !== null &&
      remaining <= limit * VIEWER_MIN_REMAINING_RATIO
    ) {
      return blockRateLimit(
        "rate-limit-exhausted",
        Math.max(
          resetAt !== null
            ? resetAt - Date.now()
            : VIEWER_RATE_LIMIT_REFRESH_MS,
          VIEWER_RATE_LIMIT_MIN_WAIT_MS
        )
      );
    }
    return { state: { status: "ok" }, ttl: VIEWER_RATE_LIMIT_REFRESH_MS };
  } catch (error) {
    return blockRateLimit(
      "rate-limit-check-failed",
      VIEWER_RETRY_MS,
      getErrorMessage(error)
    );
  }
}

const catalogAnswer = new CachedAnswer(loadCatalog);
const rateLimitAnswer = new CachedAnswer(loadRateLimit);

/**
 * Decides, per request, whether the client may use the 3D viewer: only once
 * both the viewer's catalog and its public per-origin quota (skipped with a
 * partner key or on a trusted hostname) have a good answer.
 */
export async function getViewerServerStatus(
  enabled: boolean
): Promise<ViewerServerStatus> {
  if (!enabled) {
    return { available: false, reason: "disabled" };
  }
  const [catalog, rateLimit] = await Promise.all([
    catalogAnswer.get(),
    rateLimitAnswer.get()
  ]);
  if (catalog === undefined || rateLimit === undefined) {
    return { available: false, reason: "pending" };
  }
  if (catalog.status === "failed") {
    return { available: false, reason: "catalog-failed" };
  }
  if (rateLimit.status !== "ok") {
    return {
      available: false,
      reason: rateLimit.status,
      retryAt: rateLimit.retryAt
    };
  }
  return { available: true, catalog: catalog.catalog };
}
