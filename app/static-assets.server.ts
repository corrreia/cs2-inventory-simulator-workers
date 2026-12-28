/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Ian Lucas. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { env } from "cloudflare:workers";

// The binding only looks at the path, but the development server also refuses
// hosts it doesn't know.
const ASSETS_ORIGIN = "http://localhost";

/** Reads a JSON file from `public`, or undefined when there is none. */
export async function findStaticAsset<T>(path: string) {
  const response = await env.ASSETS.fetch(new URL(path, ASSETS_ORIGIN));
  if (response.status === 404) {
    return undefined;
  }
  if (!response.ok) {
    throw new Error(`Unable to load ${path}: HTTP ${response.status}.`);
  }
  return (await response.json()) as T;
}
